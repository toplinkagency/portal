"""Capture actual browser menus on an isolated Windows runner. Never capture the desktop or a personal profile."""
import json, os, platform, re, subprocess, sys, tempfile, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageGrab, ImageStat
from pywinauto import Desktop
from pywinauto.keyboard import send_keys
from pywinauto import mouse
from pywinauto.win32structures import RECT

OUT=Path("test-results/smart-native-windows")
OUT.mkdir(parents=True,exist_ok=True)
URL="http://127.0.0.1:8765/admin.html"
def find(items,pattern,kinds=("MenuItem","Button","Text")):
    for item in items:
        try:
            if item.element_info.control_type in kinds and item.is_visible() and re.search(pattern,item.window_text(),re.I):
                return item
        except RuntimeError:
            pass
    return None

def capture(name,exe):
    desktop=Desktop(backend="uia")
    profile=tempfile.mkdtemp(prefix="tla-guide-")
    pref=Path(profile)/"Default"
    pref.mkdir()
    (pref/"Preferences").write_text(json.dumps({"translate":{"enabled":False},"translate_enabled":False,"intl":{"accept_languages":"pt-PT,pt-BR,en-US"}}),encoding="utf-8")
    process=subprocess.Popen([str(exe),"--user-data-dir="+profile,"--no-first-run","--no-default-browser-check",
        "--disable-sync","--disable-features=Translate,TranslateUI","--disable-translate","--disable-default-apps","--force-renderer-accessibility","--lang=en-US",
        "--window-size=1040,740","--window-position=0,0","--new-window",URL])
    report={"browser":name,"os":"Windows runner","locale":"en-US","captured":[],"stopped":None}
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
            file=name+"-"+step+".webp";image.save(OUT/file,"WEBP",quality=86,method=6)
            report["captured"].append({"step":step,"file":file,"control":target.window_text(),"bytes":(OUT/file).stat().st_size})
        # Do not photograph the white startup frame; wait until the clean TLA login is painted.
        if not locate(r"Entrar no painel|Enter the panel",("Button",)):raise RuntimeError("The reference login did not become visible")
        time.sleep(.4)
        menu=locate(r"customi[sz]e and control|settings and more",("Button",))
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
            if not locate(r"new (tab|window)",("MenuItem",)):
                (OUT/(name+"-menu.webp")).unlink(missing_ok=True)
                report["captured"]=[x for x in report["captured"] if x["step"]!="menu"]
                send_keys("%f")
                if not locate(r"new (tab|window)",("MenuItem",)):raise RuntimeError("Browser menu could not be opened")
        if name=="chrome":
            branch=locate(r"cast,? save(,| and)|save and share",("MenuItem",))
            if not branch:raise RuntimeError("Chrome sharing submenu was not found")
            snap("open-tools",branch);branch.click_input()
        else:
            branch=locate(r"^(More tools|Apps)$",("MenuItem",))
            if branch and "tools" in branch.window_text().lower():
                snap("open-tools",branch);branch.click_input()
                branch=locate(r"^Apps$",("MenuItem",))
            if branch:branch.click_input()
        action=locate(r"install (this|page|site|TLA)|install.*as an app",("MenuItem",))
        if not action:raise RuntimeError("The browser did not expose a manual install action")
        snap("install",action);action.click_input()
        # A toolbar may also have an Install button. Only accept a sibling of the dialog's Cancel/Not now action.
        cancel=locate(r"^(Cancel|Not now)$",("Button",))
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
                confirm=find(parent.descendants(),r"^Install( app)?$|^Install .+Admin|^Install now$",("Button",))
                if confirm:break
        if not confirm:raise RuntimeError("Native confirmation was not exposed")
        snap("confirm",confirm)
        confirm.click_input()
        time.sleep(3)
        # Launch the apps center directly with the exact ephemeral profile.
        apps_url=("edge" if name=="edge" else "chrome")+"://apps"
        subprocess.Popen([str(exe),"--user-data-dir="+profile,"--new-window",apps_url])
        for _ in range(25):
            center=next((x for x in windows() if re.search(r"Apps|Applications",x.window_text(),re.I)),None)
            if center:win=center;win.set_focus();break
            time.sleep(.3)
        app=None
        for _ in range(12):
            for doc in win.descendants(control_type="Document"):
                if not re.search("apps|applications",doc.window_text(),re.I):continue
                app=find(doc.descendants(),r"^TLA (Admin|Events.*Administra)",("Button","Hyperlink","ListItem","Text","Group","Custom","Image","DataItem"))
                if app:
                    r=app.rectangle()
                    if r.top < win.rectangle().top+85 or r.height()<10:app=None
                if app:break
            if app:break
            time.sleep(.4)
        if app:
            win.set_focus();time.sleep(.4)
            r=app.rectangle()
            visible=desktop.from_point((r.left+r.right)//2,(r.top+r.bottom)//2)
            if visible.element_info.process_id!=process.pid:raise RuntimeError("The apps center was not in the foreground")
            snap("apps",app)
        else:raise RuntimeError("Installed application entry was not exposed in the apps center")
    except Exception as error:
        report["stopped"]=type(error).__name__+": "+str(error).splitlines()[0][:130]
    finally:
        subprocess.run(["taskkill","/PID",str(process.pid),"/T","/F"],capture_output=True,check=False)
        (OUT/(name+"-capture.json")).write_text(json.dumps(report,indent=2),encoding="utf-8")
        print(name,len(report["captured"]),"verified native controls",report["stopped"] or "complete")

for name,folder,file in [("chrome","Google/Chrome/Application","chrome.exe"),("edge","Microsoft/Edge/Application","msedge.exe")]:
    exe=next((Path(os.environ[k])/folder/file for k in ("ProgramFiles","ProgramFiles(x86)") if (Path(os.environ[k])/folder/file).exists()),None)
    if exe:capture(name,exe)
