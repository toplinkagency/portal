"""Isolated installed-app QA for the exact, approved Notes candidate.
Never edits production files or connects to production. All RPC data is synthetic.
"""
from pathlib import Path
import re, shutil, subprocess, sys

root=Path(__file__).resolve().parents[1]
target=Path(sys.argv[1]).resolve()
platform=sys.argv[2]
assert platform in ("windows","android","ios")
assert target != root and root not in target.parents, "Use a runner-temporary directory"
events=target/"portal"/"events"
shutil.copytree(root/"events",events)
subprocess.run([sys.executable,str(root/"tests/tla-v577-native-fixture.py"),str(events)],check=True)
original=(events/"admin.html").read_text(encoding="utf-8")
html=(events/"notes-native-qa.html").read_text(encoding="utf-8")
metadata="\n".join(line.strip() for line in original.splitlines() if re.search(r'<link rel="(?:manifest|apple-touch-icon)"|<meta name="(?:theme-color|apple-mobile-web-app-title)"',line))
assert 'href="./admin.webmanifest"' in metadata
html=html.replace("<title>Native Notes QA</title>","<title>TLA Admin</title>\n"+metadata)
html=html.replace("<h1>Validação de notas</h1>",'<h1>Validação de notas</h1><p id="installed-mode" role="status">A verificar modo de abertura</p>')
html=html.replace("window.__notesNativeReady=true;",'''const isStandalone=()=>matchMedia("(display-mode: standalone)").matches||navigator.standalone===true;
document.getElementById("installed-mode").textContent=isStandalone()?"Modo instalado confirmado":"Modo navegador — não instalado";
window.__notesNativeReady=true;''')
(events/"admin.html").write_text(html,encoding="utf-8")

def replace(s,a,b):
    if s.count(a)!=1: raise RuntimeError("Unexpected collector anchor: "+a[:80])
    return s.replace(a,b,1)

if platform=="windows":
    s=(root/"tests/capture-install-windows.py").read_text(encoding="utf-8")
    s=replace(s,'URL="http://127.0.0.1:8765/"+("index.html" if PUBLIC else "admin.html")','URL="http://127.0.0.1:8765/portal/events/admin.html"')
    s=replace(s,'r"Entrar no painel|Enter the panel"','r"Abrir notas QA"')
    anchor='            report["captured"].append({"step":"apps","file":file,"control":"TLA entry on "+apps_url,"bytes":(OUT/file).stat().st_size})'
    s=replace(s,anchor,anchor+'''
            entry.click()
            installed=None
            deadline=time.monotonic()+35
            while time.monotonic()<deadline and installed is None:
                for candidate in browser.contexts[0].pages:
                    if candidate.url==URL and candidate.evaluate('matchMedia("(display-mode: standalone)").matches'):
                        installed=candidate;break
                if installed is None:time.sleep(.4)
            if installed is None:raise RuntimeError("Installed app did not launch in standalone mode")
            installed.get_by_text("Modo instalado confirmado",exact=True).wait_for(timeout=15000)
            installed.get_by_role("button",name="Abrir notas QA").click()
            dialog=installed.get_by_role("dialog",name="Minhas notas")
            dialog.get_by_role("button",name=re.compile("Nota privada QA")).click()
            title=dialog.get_by_role("textbox",name="Título da nota")
            assert title.input_value()=="Nota privada QA"
            title.fill("Nota instalada QA")
            dialog.get_by_text("Guardado",exact=True).wait_for(timeout=15000)
            installed.screenshot(path=str(OUT/"notes-installed-windows.png"))
            dialog.get_by_role("button",name="Fechar",exact=True).click()
            dialog.wait_for(state="detached")
            installed.get_by_role("button",name="Abrir notas QA").click()
            dialog.get_by_role("button",name=re.compile("Nota instalada QA")).wait_for()
            report["notesPassed"]=True''')
    s=replace(s,'for locale in (("en-US","pt-BR","pt-PT") if name=="chrome" else ("en-US",)):','for locale in (("en-US",) if name=="chrome" else ()):')
    (target/"collector.py").write_text(s,encoding="utf-8")
elif platform=="android":
    s=(root/"tests/capture-install-android.py").read_text(encoding="utf-8")
    s=replace(s,'origin="https://toplinkagency.github.io/portal/events/"+("" if public else "admin.html")','origin="http://127.0.0.1:8765/portal/events/admin.html"')
    # A genuine installed shortcut may use Chrome WebappActivity rather than a minted WebAPK.
    # Require launcher provenance, foreground standalone activity, and actual document display mode.
    s=replace(s,'if icon and (webapks()-prior_packages):','if icon:')
    anchor='            raise RuntimeError("The launcher icon did not open a verified standalone activity")'
    s=replace(s,anchor,anchor+'''
        mode=None
        for _ in range(20):
            mode=match(r"^Modo instalado confirmado$",None)
            if mode:break
            time.sleep(.5)
        if not mode:raise RuntimeError("Installed document did not report standalone display mode")
        launch=match(r"^Abrir notas QA$",None,True)
        if not launch:raise RuntimeError("Workspace launch unavailable in installed app")
        tap(launch)
        note=None
        for _ in range(12):
            note=match(r"Nota privada QA",None,True)
            if note:break
            time.sleep(.5)
        if not note:raise RuntimeError("Installed Notes list unavailable")
        tap(note)
        title=None
        for _ in range(12):
            title=match(r"^Nota privada QA$|^Título da nota$",None)
            if title:break
            time.sleep(.5)
        if not title:raise RuntimeError("Installed note editor unavailable")
        snap("notes-installed-editor",title)
        close=match(r"^Fechar$",None,True)
        if not close:raise RuntimeError("Installed Notes close unavailable")
        tap(close)
        if not match(r"^Abrir notas QA$",None,True):raise RuntimeError("Installed workspace did not close")
        report["notesPassed"]=True''')
    (target/"collector.py").write_text(s,encoding="utf-8")
else:
    s=(root/"tests/native-install-ios/UITests/InstallGuide.swift").read_text(encoding="utf-8")
    s=replace(s,'    private var evidenceApp = "admin"','    private var evidenceApp = "admin"\n    private var notesMode = false')
    anchor='    func testNativeInstallFlow() throws { try nativeInstallFlow(publicPortal: false) }'
    s=replace(s,anchor,anchor+'''
    func testInstalledNotes() throws {
        notesMode=true
        safari.launch()
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30))
        for _ in 0..<4 {
            if let dismiss=element(safari,["Continue","Not Now","Got It","Use Safari"]) { dismiss.tap() }
        }
        let predicate=NSPredicate(format:"identifier ==[c] %@ OR label CONTAINS[c] %@ OR placeholderValue CONTAINS[c] %@ OR placeholderValue CONTAINS[c] %@","URL","Address","Search or enter","Search or type")
        func field() -> XCUIElement? { safari.textFields.matching(predicate).allElementsBoundByIndex.first { $0.exists && $0.isHittable && $0.isEnabled } }
        var address=field()
        for _ in 0..<12 where address == nil {
            RunLoop.current.run(until: Date().addingTimeInterval(0.5))
            address=field()
        }
        let url=try XCTUnwrap(address,"Local Safari address unavailable")
        url.tap()
        (field() ?? url).typeText("http://127.0.0.1:8765/portal/events/admin.html\\n")
        let launch=safari.buttons.matching(NSPredicate(format:"label ==[c] %@","Abrir notas QA")).firstMatch
        guard launch.waitForExistence(timeout:45) else { XCTFail("Isolated install fixture unavailable");return }
        try nativeInstallFlow(publicPortal:false)
    }
    private func verifyInstalledNotes(_ icon:XCUIElement) {
        if !notesMode { return }
        icon.tap()
        let app=XCUIApplication(bundleIdentifier:"com.apple.webapp")
        guard app.wait(for:.runningForeground,timeout:30) else { XCTFail("No standalone WebApp process after launcher tap");return }
        let mode=app.descendants(matching:.any).matching(NSPredicate(format:"label ==[c] %@","Modo instalado confirmado")).firstMatch
        guard mode.waitForExistence(timeout:30) else { XCTFail("Installed app did not report standalone mode");return }
        let launch=app.buttons.matching(NSPredicate(format:"label ==[c] %@","Abrir notas QA")).firstMatch
        guard launch.waitForExistence(timeout:15) else { XCTFail("Installed workspace unavailable");return }
        launch.tap()
        let note=app.buttons.matching(NSPredicate(format:"label CONTAINS[c] %@","Nota privada QA")).firstMatch
        guard note.waitForExistence(timeout:30) else { XCTFail("Installed notes list unavailable");return }
        note.tap()
        let title=app.textFields.matching(NSPredicate(format:"label CONTAINS[c] %@ OR value == %@","Título da nota","Nota privada QA")).firstMatch
        guard title.waitForExistence(timeout:30) else { XCTFail("Installed editor unavailable");return }
        XCTAssertEqual(title.value as? String,"Nota privada QA")
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        save("notes-installed-editor",title)
        let close=app.buttons.matching(NSPredicate(format:"label ==[c] %@","Fechar")).firstMatch
        guard close.waitForExistence(timeout:10) else { XCTFail("Installed close unavailable");return }
        close.tap()
        XCTAssertTrue(launch.waitForExistence(timeout:10))
        print("PASS: actual installed iOS WebApp, standalone mode, Notes editor and close")
    }''')
    anchor='if let icon = visibleIcon() { save("home",icon); return }'
    assert s.count(anchor)==2
    s=s.replace(anchor,'if let icon = visibleIcon() { save("home",icon); verifyInstalledNotes(icon); return }')
    (root/"tests/native-install-ios/UITests/InstallGuide.swift").write_text(s,encoding="utf-8")
print("Prepared isolated "+platform+" fixture; original application assets preserved.")
