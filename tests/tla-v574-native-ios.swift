import XCTest

final class NativeCatalogQA: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func testBaseline() throws { try verifyCatalog(title: "Próximos eventos TLA", name: "before") }
    func testCandidate() throws { try verifyCatalog(title: "Eventos TLA", name: "after") }

    private func verifyCatalog(title: String, name: String) throws {
        safari.activate()
        for _ in 0..<4 {
            for label in ["Continue", "Not Now", "Got It", "Use Safari"] {
                let button = safari.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
                if button.exists && button.isHittable { button.tap(); break }
            }
        }
        let heading = safari.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", title)).firstMatch
        XCTAssertTrue(heading.waitForExistence(timeout: 45), "Expected catalog heading in native Safari")
        let fixture = safari.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", "TLA · Teste de layout")).firstMatch
        XCTAssertTrue(fixture.waitForExistence(timeout: 30), "Isolated fixture catalog must load")
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = "tla-574-ios-safari-" + name
        shot.lifetime = .keepAlways
        add(shot)
    }
}
