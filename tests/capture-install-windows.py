"""Capture actual browser menus on an isolated Windows runner. Never capture the desktop or a personal profile."""
import json, os, platform, re, subprocess, sys, tempfile, time
from pathlib import Path
from PIL import Image, ImageDraw, ImageGrab, ImageStat
from pywinauto import Desktop
from pywinauto.keyboard import send_keys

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
            try:
                # The command button is at the far end of the address toolbar. Confirm its action before retaining a frame.
                ref=locate(r"address and search|search or type|address bar",("Edit","ComboBox"))
                if ref:
                    bar=ref.rectangle()
                    at=desktop.from_point(box.right-22,(bar.top+bar.bottom)//2)
                    if at.element_info.process_id==process.pid and at.element_info.control_type=="Button":
                        snap("menu",at);at.click_input()
                    else:send_keys("%f")
                else:send_keys("%f")
            except RuntimeError:send_keys("%f")
            if not locate(r"new (tab|window)",("MenuItem",)):
                (OUT/(name+"-menu.webp")).unlink(missing_ok=True)
                report["captured"]=[x for x in report["captured"] if x["step"]!="menu"]
                raise RuntimeError("No accessible main menu after Alt+F")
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
        confirm=locate(r"^Install( app)?$|^Install .+Admin",("Button",))
        if not confirm:
            print(name,"confirmation controls",[(c.element_info.control_type,c.window_text()[:70]) for w in windows() for c in w.descendants(control_type="Button") if c.is_visible() and re.search("install|add|create|cancel|open app|confirm",c.window_text(),re.I)][:12])
            # Keyboard activation reaches some Chrome transient dialogs more reliably than a mouse click.
            send_keys("{ESC}");win.set_focus();send_keys("%f")
            branch=locate(r"cast,? save(,| and)|save and share",("MenuItem",))
            if branch:
                branch.set_focus();send_keys("{RIGHT}")
                item=locate(r"install (this|page|site|TLA)|install.*as an app",("MenuItem",))
                if item:item.set_focus();send_keys("{ENTER}")
            confirm=locate(r"^Install( app)?$|^Install .+Admin",("Button",))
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
        time.sleep(1)
        app=locate(r"^TLA (Admin|Events.*Administra)",("Button","Hyperlink","ListItem","Text","Group","Custom","Image","DataItem"))
        if app:snap("apps",app)
    except Exception as error:
        report["stopped"]=type(error).__name__+": "+str(error).splitlines()[0][:130]
    finally:
        subprocess.run(["taskkill","/PID",str(process.pid),"/T","/F"],capture_output=True,check=False)
        (OUT/(name+"-capture.json")).write_text(json.dumps(report,indent=2),encoding="utf-8")
        print(name,len(report["captured"]),"verified native controls",report["stopped"] or "complete")

for name,folder,file in [("chrome","Google/Chrome/Application","chrome.exe"),("edge","Microsoft/Edge/Application","msedge.exe")]:
    exe=next((Path(os.environ[k])/folder/file for k in ("ProgramFiles","ProgramFiles(x86)") if (Path(os.environ[k])/folder/file).exists()),None)
    if exe:capture(name,exe)
