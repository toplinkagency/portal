import XCTest
import UIKit

final class InstallGuide: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    func element(_ root: XCUIApplication, _ labels: [String]) -> XCUIElement? {
        for label in labels {
            let items = root.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@ OR identifier ==[c] %@", label, label))
            if let item = items.allElementsBoundByIndex.first(where: { $0.exists && $0.isHittable }) { return item }
        }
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
        attachment.name = "tla-safari-"+name
        attachment.lifetime = .keepAlways
        add(attachment)
    }
    func testNativeInstallFlow() throws {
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
        var add = element(safari,["Add to Home Screen"])
        for _ in 0..<4 where add == nil {
            if let more = element(safari,["View More","More Actions"]) { more.tap() }
            else { safari.swipeUp() }
            add=element(safari,["Add to Home Screen"])
        }
        let addToHome = try XCTUnwrap(add, "No native Add to Home Screen action")
        save("add-to-home",addToHome);addToHome.tap()
        let confirm = try XCTUnwrap(element(safari,["Add"]), "No native Add confirmation")
        save("confirm",confirm);confirm.tap()
        XCUIDevice.shared.press(.home)
        let springboard = XCUIApplication(bundleIdentifier:"com.apple.springboard")
        let icon = springboard.icons.matching(NSPredicate(format:"label BEGINSWITH[c] %@", "TLA")).firstMatch
        let deadline = Date().addingTimeInterval(15)
        repeat {
            if icon.exists && icon.isHittable { save("home",icon); return }
            springboard.swipeLeft()
        } while Date() < deadline
        XCTFail("No TLA icon was visible on the iPhone Home Screen")
    }
}
