import XCTest

final class NativeCatalogQA: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func testBaseline() throws { try verifyCatalog(title: "Próximos eventos TLA", name: "before") }
    func testCandidate() throws { try verifyCatalog(title: "Eventos TLA", name: "after") }

    private func capture(_ name: String) {
        let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    private func addressField() -> XCUIElement? {
        let predicate = NSPredicate(format: "identifier ==[c] %@ OR label CONTAINS[c] %@ OR placeholderValue CONTAINS[c] %@ OR placeholderValue CONTAINS[c] %@", "URL", "Address", "Search or enter", "Search or type")
        return safari.textFields.matching(predicate).allElementsBoundByIndex.first { $0.exists && $0.isHittable && $0.isEnabled }
    }

    private func verifyCatalog(title: String, name: String) throws {
        var passed = false
        defer { if !passed { capture("diagnostic-tla-574-ios-" + name) } }
        safari.launch()
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30), "Safari must be in foreground")
        for _ in 0..<4 {
            for label in ["Continue", "Not Now", "Got It", "Use Safari"] {
                let button = safari.buttons.matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
                if button.exists && button.isHittable { button.tap(); break }
            }
        }
        // Navigate through native Safari rather than the unreliable host simctl openurl service.
        var field = addressField()
        for _ in 0..<12 where field == nil {
            if let dismiss = safari.buttons.allElementsBoundByIndex.first(where: { button in
                button.exists && button.isHittable && ["Continue", "Not Now", "Got It", "Use Safari"].contains(button.label)
            }) { dismiss.tap() }
            field = addressField()
            if field == nil { RunLoop.current.run(until: Date().addingTimeInterval(0.5)) }
        }
        let address = try XCTUnwrap(field, "Native Safari address field unavailable")
        address.tap()
        let editor = addressField() ?? address
        // Every matrix job starts a clean simulator on the same local-only port.
        editor.typeText("http://127.0.0.1:8766/\n")
        let heading = safari.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", title)).firstMatch
        guard heading.waitForExistence(timeout: 60) else {
            XCTFail("Expected catalog heading in native Safari")
            return
        }
        let fixture = safari.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", "TLA · Teste de layout")).firstMatch
        guard fixture.waitForExistence(timeout: 30) else {
            XCTFail("Isolated fixture catalog must load")
            return
        }
        XCTAssertTrue(safari.state == .runningForeground, "Safari must still be foreground")
        capture("tla-574-ios-safari-" + name)
        passed = true
    }
}
