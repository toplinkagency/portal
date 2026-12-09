import XCTest
import UIKit

final class InstallGuide: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private var evidenceApp = "admin"
    func element(_ root: XCUIApplication, _ labels: [String]) -> XCUIElement? {
        for label in labels {
            let items = root.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", label, label))
            if let item = items.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) { return item }
        }
        return nil
    }
    // The iOS share extension may own the confirmation sheet after Safari hands it off.
    // Probe only running UI processes. Activating a service here would dismiss the sheet.
    func confirmation(in roots: [XCUIApplication]) -> XCUIElement? {
        let predicate = NSPredicate(format: "label IN[c] %@ OR identifier IN[c] %@",
                                    ["Add", "Adicionar"], ["Add", "AddButton", "Adicionar"])
        let deadline = Date().addingTimeInterval(22)
        repeat {
            for root in roots where root.state != .notRunning && root.state != .unknown {
                let buttons = root.buttons.matching(predicate)
                if let button = buttons.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) {
                    return button
                }
            }
            RunLoop.current.run(until: Date().addingTimeInterval(0.35))
        } while Date() < deadline
        return nil
    }
    func save(_ name: String, _ element: XCUIElement) {
        let shot = XCUIScreen.main.screenshot().image
        let image = UIGraphicsImageRenderer(size: shot.size).image { _ in
            shot.draw(at: .zero)
            UIColor(red: 0.97, green: 0.78, blue: 0.33, alpha: 1).setStroke()
            let path = UIBezierPath(roundedRect: element.frame.insetBy(dx: -2, dy: -2), cornerRadius: 5)
            path.lineWidth = 3
            path.stroke()
        }
        let attachment = XCTAttachment(image: image)
        attachment.name = "tla-safari-"+evidenceApp+"-"+name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
    func testNativeInstallFlow() throws { try nativeInstallFlow(publicPortal: false) }
    func testPublicNativeInstallFlow() throws { try nativeInstallFlow(publicPortal: true) }
    private func nativeInstallFlow(publicPortal: Bool) throws {
        evidenceApp = publicPortal ? "events" : "admin"
        safari.activate()
        for _ in 0..<4 {
            if let dismiss = element(safari, ["Continue","Not Now","Got It","Use Safari"]) { dismiss.tap() }
        }
        var share = element(safari, ["Share","Share…","ShareButton","ShareButtonTab"])
        if share == nil, let more = element(safari, ["Page Menu","PageMenuButton","More","More Options","MoreButton"]) {
            save("menu", more); more.tap(); share = element(safari, ["Share","Share…","ShareButton","ShareButtonTab"])
        }
        let shareButton = try XCTUnwrap(share, "Safari did not expose a Share action")
        save("share",shareButton);shareButton.tap()
        let addLabels = ["Add to Home Screen", "Adicionar à Tela de Início", "Adicionar ao ecrã principal"]
        let shareRoots = [safari, XCUIApplication(bundleIdentifier: "com.apple.springboard"), XCUIApplication(bundleIdentifier: "com.apple.SafariViewService")]
        func visibleAdd() -> XCUIElement? {
            for root in shareRoots where root.state != .notRunning && root.state != .unknown {
                if let action = element(root, addLabels) { return action }
            }
            return nil
        }
        var add = visibleAdd()
        for _ in 0..<6 where add == nil {
            let active = shareRoots.first(where: { $0.state == .runningForeground }) ?? safari
            if let more = element(active,["View More","More Actions","Ver Mais","Ver mais","More"]) { more.tap() }
            else { active.swipeUp() }
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
            add=visibleAdd()
        }
        let addToHome = try XCTUnwrap(add, "No native Add to Home Screen action")
        save("add-to-home",addToHome);addToHome.tap()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let roots = [safari, springboard, XCUIApplication(bundleIdentifier: "com.apple.SafariViewService"),
                     XCUIApplication(bundleIdentifier: "com.apple.webapp")]
        guard let confirm = confirmation(in: roots) else {
            // Diagnostics belong to the isolated QA artefact, never to the install guide.
            let diagnostic = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            diagnostic.name = "diagnostic-post-share"
            diagnostic.lifetime = .keepAlways
            self.add(diagnostic)
            let size = CGSize(width: 290, height: 630)
            let screen = XCUIScreen.main.screenshot().image
            let preview = UIGraphicsImageRenderer(size: size).image { _ in screen.draw(in: CGRect(origin: .zero, size: size)) }
            if let bytes = preview.jpegData(compressionQuality: 0.55) {
                let encoded = bytes.base64EncodedString()
                for offset in stride(from: 0, to: encoded.count, by: 1024) {
                    print("TLA_QA_SHEET_PREVIEW", offset, String(encoded.dropFirst(offset).prefix(1024)))
                }
            }
            for root in roots where root.state == .runningForeground {
                let names = root.buttons.allElementsBoundByIndex.filter { $0.exists && $0.isHittable }.prefix(24).map { $0.label }
                print("TLA_QA_SHEET_BUTTONS", names)
            }
            XCTFail("No hittable native Add confirmation in the Safari or system sheet")
            return
        }
        save("confirm",confirm);confirm.tap()
        _ = springboard.wait(for: .runningForeground, timeout: 4)
        if springboard.state != .runningForeground { XCUIDevice.shared.press(.home) }
        let iconName = publicPortal ? "TLA Events" : "TLA Admin"
        let icon = springboard.icons.matching(NSPredicate(format:"label ==[c] %@", iconName)).firstMatch
        let deadline = Date().addingTimeInterval(15)
        repeat {
            if icon.exists && icon.isHittable { save("home",icon); return }
            springboard.swipeLeft()
        } while Date() < deadline
        XCTFail("No TLA icon was visible on the iPhone Home Screen")
    }
}
