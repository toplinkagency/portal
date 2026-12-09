import XCTest
import UIKit

final class InstallGuide: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private var evidenceApp = "admin"
    func element(_ root: XCUIApplication, _ labels: [String]) -> XCUIElement? {
        for label in labels {
            let items = root.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", label, label))
            if let item = items.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable && $0.isEnabled }) { return item }
        }
        return nil
    }
    // The iOS share extension may own the confirmation sheet after Safari hands it off.
    // Probe only running UI processes. Activating a service here would dismiss the sheet.
    func confirmation(in roots: [XCUIApplication], names: [String]) -> XCUIElement? {
        let predicate = NSPredicate(format: "label IN[c] %@ OR identifier IN[c] %@",
                                    ["Add", "Adicionar"], ["Add", "AddButton", "Adicionar"])
        let identity = NSPredicate(format: "label IN[c] %@", names)
        let deadline = Date().addingTimeInterval(35)
        repeat {
            for root in roots where root.state != .notRunning && root.state != .unknown {
                let buttons = root.buttons.matching(predicate)
                let labeledName = root.descendants(matching: .any).matching(identity).allElementsBoundByIndex.contains { $0.exists && !$0.frame.isEmpty }
                let typedName = root.textFields.allElementsBoundByIndex.contains { field in
                    guard field.exists, !field.frame.isEmpty, let value = field.value as? String else { return false }
                    return names.contains { $0.caseInsensitiveCompare(value) == .orderedSame }
                }
                let hasName = labeledName || typedName
                if hasName, let button = buttons.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable && $0.isEnabled }) {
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
        let shareLabels = ["Share","Share…","ShareButton","ShareButtonTab","Compartilhar","Partilhar"]
        var share = element(safari, shareLabels)
        if share == nil, let more = element(safari, ["Page Menu","PageMenuButton","Menu da Página","Menu Página","More","More Options","MoreButton","Mais"]) {
            save("menu", more); more.tap()
            for _ in 0..<12 where share == nil {
                RunLoop.current.run(until: Date().addingTimeInterval(0.5))
                share = element(safari, shareLabels)
            }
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
        var expanded = false
        for _ in 0..<14 where add == nil {
            RunLoop.current.run(until: Date().addingTimeInterval(0.8))
            add=visibleAdd()
            if add != nil { break }
            let active = shareRoots.filter { $0.state == .runningForeground }
            if !expanded, let more = active.compactMap({ element($0, ["View More","More Actions","Ver Mais","Ver mais","Show More"]) }).first {
                save("more", more); more.tap(); expanded = true
            } else if let sheet = active.compactMap({ root in
                root.scrollViews.allElementsBoundByIndex.first { $0.exists && $0.isHittable && $0.frame.height > 100 }
            }).first {
                sheet.swipeUp()
            } else if safari.state == .runningForeground {
                safari.swipeUp()
            }
            add=visibleAdd()
        }
        if add == nil {
            let diagnostic = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            diagnostic.name = "diagnostic-add-action-"+evidenceApp
            diagnostic.lifetime = .keepAlways
            self.add(diagnostic)
        }
        let addToHome = try XCTUnwrap(add, "No native Add to Home Screen action")
        save("add-to-home",addToHome);addToHome.tap()
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let roots = [safari, springboard, XCUIApplication(bundleIdentifier: "com.apple.SafariViewService"),
                     XCUIApplication(bundleIdentifier: "com.apple.webapp")]
        let expectedNames = publicPortal ? ["TLA Events"] : ["TLA Admin","TLA Events · Administração"]
        guard let confirm = confirmation(in: roots, names: expectedNames) else {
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
                let names = root.buttons.allElementsBoundByIndex.filter { $0.exists && $0.isHittable && $0.isEnabled }.prefix(24).map { $0.label }
                print("TLA_QA_SHEET_BUTTONS", names)
            }
            XCTFail("No hittable native Add confirmation in the Safari or system sheet")
            return
        }
        save("confirm",confirm);confirm.tap()
        _ = springboard.wait(for: .runningForeground, timeout: 4)
        if springboard.state != .runningForeground { XCUIDevice.shared.press(.home) }
        let icons = springboard.icons.matching(NSPredicate(format:"label IN[c] %@", expectedNames))
        func visibleIcon() -> XCUIElement? {
            icons.allElementsBoundByIndex.first { $0.exists && $0.isHittable }
        }
        // Installation may finish after SpringBoard first appears. Check before paging.
        let settle = Date().addingTimeInterval(12)
        repeat {
            if let icon = visibleIcon() { save("home",icon); return }
            RunLoop.current.run(until: Date().addingTimeInterval(1))
        } while Date() < settle
        // Search both directions; the initial page need not precede the installed icon.
        for direction in [true, false] {
            for _ in 0..<4 {
                if direction { springboard.swipeRight() } else { springboard.swipeLeft() }
                if let icon = visibleIcon() { save("home",icon); return }
            }
        }
        let diagnostic = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        diagnostic.name = "diagnostic-home-"+evidenceApp
        diagnostic.lifetime = .keepAlways
        self.add(diagnostic)
        XCTFail("No TLA icon was visible on the iPhone Home Screen")
    }
}
