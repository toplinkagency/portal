"""Capture actual browser menus on an isolated Windows runner. Never capture the desktop or a personal profile."""
import json, os, platform, re, subprocess, sys, tempfile, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageGrab, ImageStat
from pywinauto import Desktop
from pywinauto.keyboard import send_keys
from pywinauto import mouse
from pywinauto.win32structures import RECT
from playwright.sync_api import sync_playwright

OUT=Path("test-results/smart-native-windows")
OUT.mkdir(parents=True,exist_ok=True)
PUBLIC=os.environ.get("TLA_QA_APP")=="events"
APP="TLA Events" if PUBLIC else "TLA Admin"
URL="http://127.0.0.1:8765/"+("index.html" if PUBLIC else "admin.html")
def find(items,pattern,kinds=("MenuItem","Button","Text")):
    for item in items:
        try:
            if item.element_info.control_type in kinds and item.is_visible() and re.search(pattern,item.window_text(),re.I):
                return item
        except RuntimeError:
            pass
    return None

def capture(name,exe,locale="en-US"):
    prefix=("events-" if PUBLIC else "")+("" if locale=="en-US" else locale.lower()+"-")
    new_tab={"en-US":r"new (tab|window)","pt-BR":r"Nova guia","pt-PT":r"Novo separador"}[locale]
    desktop=Desktop(backend="uia")
    profile=tempfile.mkdtemp(prefix="tla-guide-")
    pref=Path(profile)/"Default"
    pref.mkdir()
    (pref/"Preferences").write_text(json.dumps({"translate":{"enabled":False},"translate_enabled":False,"intl":{"accept_languages":locale}}),encoding="utf-8")
    (Path(profile)/"Local State").write_text(json.dumps({"intl":{"app_locale":locale}}),encoding="utf-8")
    process=subprocess.Popen([str(exe),"--user-data-dir="+profile,"--no-first-run","--no-default-browser-check",
        "--remote-debugging-address=127.0.0.1","--remote-debugging-port=0","--disable-sync","--disable-features=Translate,TranslateUI","--disable-translate","--disable-default-apps","--force-renderer-accessibility","--lang="+locale,
        "--window-size=1040,740","--window-position=0,0","--new-window",URL])
    report={"app":APP,"origin":URL,"browser":name,"os":"Windows runner","locale":locale,"verifiedLocale":None,"captured":[],"stopped":None}
    report["osVersion"]=platform.version()
    report["browserVersion"]=subprocess.run(["powershell","-NoProfile","-Command","(Get-Item -LiteralPath '"+str(exe).replace("'","''")+"').VersionInfo.ProductVersion"],capture_output=True,text=True).stdout.strip()
    print(name,report["browserVersion"],report["osVersion"])
    try:
        # Restrict the frame and every UIA lookup to the new browser process.
        def windows():
            return [w for w in desktop.windows(process=process.pid,visible_only=True) if w.element_info.class_name.startswith("Chrome_WidgetWin")]
        win=None
        for _ in range(50):
            win=next((x for x in windows() if re.search("TLA|Administração",x.window_text(),re.I)),None)
            if win:break
            time.sleep(.2)
        if not win:raise RuntimeError("No accessible isolated browser window")
        win.set_focus()
        def locate(pattern,kinds):
            for _ in range(12):
                for w in windows():
                    obj=find(w.descendants(),pattern,kinds)
                    if obj:return obj
                time.sleep(.15)
            return None
        def snap(step,target):
            box=win.rectangle();marked=target.rectangle()
            if min(box.width(),box.height())<200 or marked.width()<3:raise RuntimeError("Unusable native frame")
            # Refuse to capture any pixels outside the controlled window.
            if marked.left<box.left or marked.right>box.right or marked.top<box.top or marked.bottom>box.bottom:raise RuntimeError("Menu outside the isolated frame")
            image=ImageGrab.grab(bbox=(box.left,box.top,box.right,box.bottom)).convert("RGB")
            if max(ImageStat.Stat(image).stddev)<8:raise RuntimeError("Native desktop did not supply visible pixels")
            rect=[max(1,marked.left-box.left-2),max(1,marked.top-box.top-2),min(image.width-2,marked.right-box.left+2),min(image.height-2,marked.bottom-box.top+2)]
            ImageDraw.Draw(image).rounded_rectangle(rect,radius=4,outline="#f7c853",width=3)
            file=prefix+name+"-"+step+".webp";image.save(OUT/file,"WEBP",quality=86,method=6)
            report["captured"].append({"step":step,"file":file,"control":target.window_text(),"bytes":(OUT/file).stat().st_size})
        # Do not photograph the white startup frame; wait until the clean TLA login is painted.
        if PUBLIC:
            if not locate(r"Pesquisar eventos|Próximos eventos TLA|Atualizar eventos",("Text","Button","Edit")):raise RuntimeError("The public Events catalogue did not become visible")
        elif not locate(r"Entrar no painel|Enter the panel",("Button",)):raise RuntimeError("The reference login did not become visible")
        time.sleep(.4)
        menu=locate(r"customi[sz]e and control|settings and more|personalizar e controlar|personalize e controle|definições e muito mais|configurações e mais",("Button",))
        if menu:
            snap("menu",menu);menu.click_input()
        else:
            # The menu shortcut is localized by the browser and works without a toolbar label.
            box=win.rectangle()
            # This alternate point is retained only after the actual click exposes the browser's New tab menu.
            x=box.right-22
            y=box.top+62
            class MenuPoint:
                def rectangle(self):return RECT(x-12,y-12,x+12,y+12)
                def window_text(self):return "Main menu (verified by opening)"
            snap("menu",MenuPoint())
            mouse.click(coords=(x,y))
            if not locate(new_tab,("MenuItem",)):
                (OUT/(prefix+name+"-menu.webp")).unlink(missing_ok=True)
                report["captured"]=[x for x in report["captured"] if x["step"]!="menu"]
                send_keys("%f")
                if not locate(new_tab,("MenuItem",)):raise RuntimeError("Browser menu could not be opened")
        # A requested flag is not proof of the visible browser language. Verify the native menu.
        language_control=locate(new_tab,("MenuItem",))
        if not language_control:
            (OUT/(prefix+name+"-menu.webp")).unlink(missing_ok=True)
            report["captured"]=[x for x in report["captured"] if x["step"]!="menu"]
            raise RuntimeError("The requested Chrome interface language was not verified: "+locale)
        report["verifiedLocale"]={"locale":locale,"control":language_control.window_text()}
        if name=="chrome":
            branch=locate(r"cast,? save(,| and)|save and share|transmitir.*salvar.*compartilhar|transmitir.*guardar.*partilhar",("MenuItem",))
            if not branch:raise RuntimeError("Chrome sharing submenu was not found")
            snap("open-tools",branch);branch.click_input()
        else:
            branch=locate(r"^(More tools|Apps)$",("MenuItem",))
            if branch and "tools" in branch.window_text().lower():
                snap("open-tools",branch);branch.click_input()
                branch=locate(r"^Apps$",("MenuItem",))
            if branch:branch.click_input()
        action=locate(r"install (this|page|site|TLA)|install.*as an app|instalar (esta página|este site|TLA)|instalar.*como (app|aplicação|aplicativo)",("MenuItem",))
        if not action:raise RuntimeError("The browser did not expose a manual install action")
        snap("install",action);action.click_input()
        # A toolbar may also have an Install button. Only accept a sibling of the dialog's Cancel/Not now action.
        cancel=locate(r"^(Cancel|Not now|Cancelar|Agora não)$",("Button",))
        confirm=None
        if cancel:
            parent=cancel
            for _ in range(4):
                parent=parent.parent()
                if not parent or parent.element_info.control_type in ("Window","Document","ToolBar"):break
                box=parent.rectangle()
                if box.width()>win.rectangle().width()*.83:break
                labels=[(x.window_text() or "")[:64] for x in parent.descendants(control_type="Button")]
                print(name,"confirmation buttons",labels[:9])
                confirm=find(parent.descendants(),r"^Install( app)?$|^Install .+TLA|^Install .+Admin|^Install now$|^Instalar( (app|aplicação|aplicativo))?$|^Instalar agora$",("Button",))
                if confirm:break
        if not confirm and cancel and name=="chrome":
            # Some builds show an introduction before the installation confirmation.
            parent=cancel.parent()
            for _ in range(3):
                if not parent or parent.rectangle().width()>win.rectangle().width()*.83:break
                next_button=find(parent.descendants(),r"^(Next|Avançar|Seguinte)$",("Button",))
                if next_button:snap("wizard",next_button);next_button.click_input();time.sleep(1);break
                parent=parent.parent()
            cancel=locate(r"^(Cancel|Not now|Back|Cancelar|Agora não|Voltar|Anterior)$",("Button",))
            if cancel:
                parent=cancel.parent()
                for _ in range(4):
                    if not parent or parent.rectangle().width()>win.rectangle().width()*.83:break
                    print(name,"after Next",[(x.window_text() or "")[:64] for x in parent.descendants(control_type="Button")][:9])
                    confirm=find(parent.descendants(),r"^Install( app)?$|^Install now$|^Add app$|^Instalar( (app|aplicação|aplicativo))?$|^Instalar agora$|^Adicionar (app|aplicação|aplicativo)$",("Button",))
                    if confirm:break
                    parent=parent.parent()
        if not confirm:raise RuntimeError("Native confirmation was not exposed")
        snap("confirm",confirm)
        confirm.click_input()
        time.sleep(3)
        # Read only the installed-apps page of this disposable profile. A verified app entry is required.
        port=int((Path(profile)/"DevToolsActivePort").read_text().splitlines()[0])
        if not 0<port<65536:raise RuntimeError("No disposable browser port")
        with sync_playwright() as pw:
            browser=pw.chromium.connect_over_cdp("http://127.0.0.1:"+str(port))
            page=browser.contexts[0].new_page()
            apps_url=("edge" if name=="edge" else "chrome")+"://apps/"
            page.goto(apps_url,wait_until="domcontentloaded",timeout=12000)
            if not page.url.startswith(apps_url):raise RuntimeError("Did not reach installed-apps page")
            expected=re.compile(r"^\s*TLA Events(?:\s+app)?\s*$" if PUBLIC else r"^\s*TLA (Admin|Events.*Administra)(?:.*)$",re.I)
            attr_names=["TLA Events"] if PUBLIC else ["TLA Admin","TLA Events · Administração"]
            labels=[page.get_by_text(expected),page.get_by_role("button",name=expected),page.get_by_role("link",name=expected)]
            for app_name in attr_names:
                labels.extend([page.get_by_label(app_name,exact=True),page.get_by_title(app_name,exact=True),page.locator('[aria-label="'+app_name+'"],[title="'+app_name+'"]')])
            entry=None
            for attempt in range(60):
                entry=next((x for group in labels for x in group.all() if x.is_visible()),None)
                if entry:break
                if attempt==30:page.reload(wait_until="domcontentloaded",timeout=12000)
                time.sleep(.5)
            if not entry:raise RuntimeError("No verified "+APP+" entry visible on the installed-apps page")
            entry.scroll_into_view_if_needed()
            value=entry.bounding_box()
            if not value or min(value["height"],value["width"])<8:raise RuntimeError("Unusable app entry bounds")
            import io
            img=Image.open(io.BytesIO(page.screenshot())).convert("RGB")
            x,y,w,h=[int(value[k]) for k in ("x","y","width","height")]
            ImageDraw.Draw(img).rounded_rectangle([max(0,x-3),max(0,y-3),min(img.width-1,x+w+3),min(img.height-1,y+h+3)],radius=5,outline="#f7c853",width=3)
            file=prefix+name+"-apps.webp";img.save(OUT/file,"WEBP",quality=86,method=6)
            report["captured"].append({"step":"apps","file":file,"control":"TLA entry on "+apps_url,"bytes":(OUT/file).stat().st_size})
    except Exception as error:
        report["stopped"]=type(error).__name__+": "+str(error).splitlines()[0][:130]
    finally:
        subprocess.run(["taskkill","/PID",str(process.pid),"/T","/F"],capture_output=True,check=False)
        (OUT/(prefix+name+"-capture.json")).write_text(json.dumps(report,indent=2),encoding="utf-8")
        print(APP,name,locale,len(report["captured"]),"verified native controls",report["stopped"] or "complete")
        print(json.dumps(report,ensure_ascii=True))

for name,folder,file in [("chrome","Google/Chrome/Application","chrome.exe"),("edge","Microsoft/Edge/Application","msedge.exe")]:
    exe=next((Path(os.environ[k])/folder/file for k in ("ProgramFiles","ProgramFiles(x86)") if (Path(os.environ[k])/folder/file).exists()),None)
    if exe:
        for locale in (("en-US","pt-BR","pt-PT") if name=="chrome" else ("en-US",)):
            capture(name,exe,locale)
