import XCTest

final class NativeCatalogQA: XCTestCase {
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func testBaseline() throws { try verifyCatalog(title: "Próximos eventos TLA", name: "before") }
    func testCandidate() throws { try verifyCatalog(title: "Eventos TLA", name: "after"); try verifyNotes() }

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

    private func verifyNotes() throws {
        var passed = false
        defer {
            if !passed {
                capture("diagnostic-tla-577-native-notes")
                let hierarchy = XCTAttachment(string: safari.debugDescription)
                hierarchy.name = "diagnostic-tla-577-native-notes-hierarchy"
                hierarchy.lifetime = .keepAlways
                add(hierarchy)
                print(safari.debugDescription)
            }
        }
        // The catalog can collapse Safari's address toolbar. Follow a local fixture-only
        // hyperlink after the untouched catalog evidence has been captured.
        let link = safari.links.matching(NSPredicate(format: "label ==[c] %@", "Abrir workspace de notas QA")).firstMatch
        for _ in 0..<12 {
            if link.exists && link.isHittable { break }
            let web = safari.webViews.firstMatch
            if web.exists && web.isHittable { web.swipeUp() } else { safari.swipeUp() }
        }
        guard link.exists && link.isHittable else { XCTFail("Local Notes navigation link unavailable in native Safari"); return }
        link.tap()
        let launch = safari.buttons.matching(NSPredicate(format: "label ==[c] %@", "Abrir notas QA")).firstMatch
        guard launch.waitForExistence(timeout: 45) else { XCTFail("Notes native fixture failed to load"); return }
        let ready = safari.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", "Módulos prontos")).firstMatch
        guard ready.waitForExistence(timeout: 30) else { XCTFail("Notes modules did not initialize"); return }
        let usable = NSPredicate { _, _ in launch.exists && launch.isEnabled && launch.isHittable }
        let expectation = XCTNSPredicateExpectation(predicate: usable, object: nil)
        guard XCTWaiter.wait(for: [expectation], timeout: 15) == .completed else { XCTFail("Notes launch button is not ready"); return }
        launch.tap()
        let heading = safari.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", "Minhas notas")).firstMatch
        guard heading.waitForExistence(timeout: 20) else { XCTFail("Native Notes workspace did not open"); return }
        let note = safari.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Nota privada QA")).firstMatch
        guard note.waitForExistence(timeout: 30) else { XCTFail("Native notes list unavailable after workspace opened"); return }
        note.tap()
        let title = safari.textFields.matching(NSPredicate(format: "label CONTAINS[c] %@ OR value == %@", "Título da nota", "Nota privada QA")).firstMatch
        guard title.waitForExistence(timeout: 30) else { XCTFail("Native notes editor unavailable"); return }
        XCTAssertEqual(title.value as? String, "Nota privada QA")
        XCTAssertFalse(safari.keyboards.firstMatch.exists, "Opening a note must not open the keyboard")
        XCTAssertTrue(safari.state == .runningForeground)
        capture("tla-5710-native-ios-notes-editor")
        XCTAssertFalse(safari.buttons.matching(NSPredicate(format: "label ==[c] %@", "Concentração")).firstMatch.exists)
        for label in ["Inserir conteúdo", "Mais formatação", "Mais ações da nota"] {
            let trigger = safari.descendants(matching: .any).matching(NSPredicate(format: "label ==[c] %@", label)).firstMatch
            guard trigger.waitForExistence(timeout: 10), trigger.isHittable else { XCTFail("Notes menu trigger unavailable: " + label); return }
            trigger.tap()
            let dismiss = safari.buttons.matching(NSPredicate(format: "label ==[c] %@", "Fechar menu")).firstMatch
            guard dismiss.waitForExistence(timeout: 10), dismiss.isHittable else { XCTFail("Notes menu clipped or not dismissible: " + label); return }
            capture("tla-5710-native-ios-menu-" + label)
            dismiss.tap()
        }
        let close = safari.buttons.matching(NSPredicate(format: "label ==[c] %@", "Fechar")).firstMatch
        guard close.waitForExistence(timeout: 10) else { XCTFail("Native notes close button unavailable"); return }
        close.tap()
        XCTAssertTrue(launch.waitForExistence(timeout: 10))
        capture("tla-577-native-ios-notes-closed")
        passed = true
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
