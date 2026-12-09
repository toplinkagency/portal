"""On the new CI emulator only, record the real Chrome menu and installation UI."""
from pathlib import Path
import subprocess as sp, re, time, io, json, os
from xml.etree import ElementTree as ET
from PIL import Image,ImageDraw
out=Path("test-results/smart-native-android");out.mkdir(parents=True,exist_ok=True)
public=os.environ.get("TLA_QA_APP")=="events"
origin="https://toplinkagency.github.io/portal/events/"+("" if public else "admin.html")
prefix="events-" if public else ""
report={"app":"TLA Events" if public else "TLA Admin","origin":origin,"platform":"Android emulator","browser":"Chrome","locale":"en-US","captured":[]}
def adb(*args):return sp.check_output(["adb",*args],timeout=25)
def screen():
    # The launcher and first-run overlays may not have an idle accessibility window yet.
    name="/data/local/tmp/tla-install-guide.xml"
    for _ in range(3):
        try:
            adb("shell","rm","-f",name)
            adb("shell","uiautomator","dump",name)
            return ET.fromstring(adb("shell","cat",name).strip())
        except (sp.SubprocessError,ET.ParseError):
            time.sleep(.8)
    return ET.Element("hierarchy")
def match(query,packages=("com.android.chrome",),action=False):
    for node in screen().iter("node"):
        if packages and node.get("package") not in packages:continue
        if action and node.get("clickable")!="true" and not node.get("class","").endswith("Button"):continue
        label=node.get("text") or node.get("content-desc") or ""
        if re.search(query,label,re.I):
            x=list(map(int,re.findall(r"\d+",node.get("bounds",""))))
            if len(x)==4 and x[2]>x[0] and x[3]>x[1]:return (label,x)
def observed_outcome():
    # Report only fixed installer outcomes from a disposable profile. No URLs or full logs.
    raw=adb("logcat","-d","-t","2000","-v","brief").decode(errors="replace")
    patterns={
        "insufficient-storage":r"INSUFFICIENT_STORAGE|insufficient (?:disk )?space",
        "play-account-required":r"ACCOUNT_NOT_FOUND|ACCOUNT_MISSING|authentication is required",
        "signing-service-timeout":r"(?:webapk|mint).*(?:timed? out|timeout)",
        "signing-service-http-error":r"(?:webapk|mint).*(?:HTTP[^0-9]{0,8}[45][0-9]{2})",
        "install-rejected":r"INSTALL_FAILED_[A-Z_]+",
        "network-unavailable":r"ERR_(?:NAME_NOT_RESOLVED|INTERNET_DISCONNECTED|CONNECTION_TIMED_OUT)",
    }
    relevant=[line for line in raw.splitlines() if re.search(r"webapk|WebApkInstaller|cr_WebApk|WebApkInstall",line,re.I)]
    return [key for key,pattern in patterns.items() if any(re.search(pattern,line,re.I) for line in relevant)]
def histogram_buckets():
    # Read the stock browser's own diagnostic UI. Return only numeric bucket/count pairs.
    adb("shell","am","start","-a","android.intent.action.VIEW","-d",origin,"com.android.chrome")
    time.sleep(1)
    address=match(r"^Search or type web address$|^Address bar$|toplinkagency.github.io")
    if not address:return []
    tap(address)
    adb("shell","input","keycombination","KEYCODE_CTRL_LEFT","KEYCODE_A")
    adb("shell","input","text","chrome://histograms/WebApk.Install.InstallResult")
    adb("shell","input","keyevent","KEYCODE_ENTER");time.sleep(2)
    texts=[n.get("text","") for n in screen().iter("node") if n.get("package")=="com.android.chrome"]
    if not any("WebApk.Install.InstallResult" in t and "recorded" in t.lower() for t in texts):return []
    return sorted({(int(i),int(n)) for t in texts for i,n in re.findall(r"(?m)^\s*(\d+)\s+[-O\.]+\s*\(\s*(\d+)\s*=",t) if int(n)>0})
def tap(hit):
    _,(l,t,r,b)=hit;adb("shell","input","tap",str((l+r)//2),str((t+b)//2));time.sleep(1)
def snap(step,hit):
    # The public catalogue can contain event images. Export only the clean launcher for this variant.
    if public and step!="home":return
    label,xy=hit
    im=Image.open(io.BytesIO(adb("exec-out","screencap","-p"))).convert("RGB")
    l,t,r,b=xy;ImageDraw.Draw(im).rounded_rectangle([max(0,l-3),max(0,t-3),min(im.width-1,r+3),min(im.height-1,b+3)],radius=5,outline="#f7c853",width=4)
    name=prefix+step+".webp";im.save(out/name,"WEBP",quality=84,method=6);report["captured"].append({"file":name,"step":step,"control":label,"bytes":(out/name).stat().st_size})
try:
    packages=adb("shell","pm","list","packages","com.android.chrome").decode()
    if "package:com.android.chrome" not in packages:raise RuntimeError("The system image does not include Google Chrome")
    info=adb("shell","dumpsys","package","com.android.chrome").decode()
    report["version"]=re.search(r"versionName=([^\s]+)",info).group(1)
    report["osVersion"]=adb("shell","getprop","ro.build.version.release").decode().strip()
    adb("shell","am","start","-a","android.intent.action.VIEW","-d",origin,"com.android.chrome")
    for _ in range(12):
        if match(r"More options|Customize and control"):break
        first=match(r"^(Use without an account|Accept & continue|Continue without an account|No thanks|Got it|Skip|Continue)$")
        if first:tap(first)
        else:time.sleep(1)
    menu=match(r"More options|Customize and control")
    if not menu:raise RuntimeError("Native Chrome menu unavailable")
    time.sleep(5)
    snap("menu",menu);tap(menu)
    choice=match(r"install app|install and create shortcut|add to home screen|install page")
    for _ in range(3):
        if choice and re.search("install",choice[0],re.I):break
        adb("shell","input","keyevent","KEYCODE_BACK");time.sleep(3)
        menu=match(r"More options|Customize and control")
        if not menu:break
        tap(menu);choice=match(r"install app|install and create shortcut|add to home screen|install page")
    if not choice:raise RuntimeError("No install action exposed in this Chrome build")
    snap("install-option",choice);tap(choice)
    # Some Chrome editions show Install / Create shortcut before the real confirmation sheet.
    # Require the installation title, the exact Install action and Cancel together.
    if match(r"^Create shortcut$",None) and not match(r"^Cancel$",None):
        installation=match(r"^Install$",None)
        if not installation:raise RuntimeError("The install/shortcut picker has no installation option")
        snap("picker",installation);tap(installation)
    confirm=None
    for _ in range(4):
        title=match(r"^Install app$|^Install application$",None)
        cancel=match(r"^Cancel$",None)
        if title and cancel:
            confirm=match(r"^Install$",None)
            if confirm:break
        time.sleep(1)
    if not confirm:raise RuntimeError("No verified native installation confirmation")
    prior_packages=set(adb("shell","pm","list","packages","org.chromium.webapk").decode().splitlines())
    snap("confirm",confirm);tap(confirm)
    time.sleep(4)
    if match(r"^Add to Home screen$",None):
        add=match(r"^Add automatically$|^Add$",None)
        if add:tap(add)
    # The Play provider can finish after the confirmation has closed. Never alter device security or sideload a WebAPK.
    def webapks():
        return {p.strip() for p in adb("shell","pm","list","packages","org.chromium.webapk").decode().splitlines() if p.startswith("package:")}
    deadline=time.monotonic()+75
    # Some launchers request pinning later than the initial four-second check.
    while not (webapks()-prior_packages) and time.monotonic()<deadline:
        pin=match(r"^Add automatically$",("com.google.android.apps.nexuslauncher","com.android.launcher3"))
        if pin:tap(pin)
        time.sleep(3)
    adb("shell","input","keyevent","KEYCODE_HOME");time.sleep(2)
    icon=None
    size=adb("shell","wm","size").decode()
    w,h=map(int,re.findall(r"(\d+)x(\d+)",size)[-1])
    resolved=adb("shell","cmd","package","resolve-activity","--brief","-a","android.intent.action.MAIN","-c","android.intent.category.HOME").decode().splitlines()
    homes=[v.strip().split("/",1)[0] for v in resolved if "/" in v and re.fullmatch(r"[a-zA-Z0-9._]+/[a-zA-Z0-9._]+",v.strip())]
    launchers=tuple(dict.fromkeys([*homes,"com.google.android.apps.nexuslauncher","com.android.launcher3"]))
    report["launcher"]=homes[0] if homes else None
    wanted=r"^TLA Events(?:[,· ]+(?:app|application))?$" if public else r"^TLA (Admin|Events.*Administra).*"
    for attempt in range(12):
        icon=match(wanted,launchers)
        if icon:break
        if attempt==2:
            adb("shell","input","keyevent","KEYCODE_HOME");time.sleep(.7)
            adb("shell","input","swipe",str(w//2),str(h*8//10),str(w//2),str(h//6),"500")
        elif attempt<2:adb("shell","input","swipe",str(w*8//10),str(h//2),str(w//5),str(h//2),"400")
        elif attempt>=3:
            # Search the disposable launcher's application drawer; the icon can be below the fold.
            adb("shell","input","swipe",str(w//2),str(h*8//10),str(w//2),str(h*3//10),"400")
        time.sleep(4)
    report["installedWebApkCount"]=len([item for item in adb("shell","pm","list","packages","org.chromium.webapk").decode().splitlines() if item.startswith("package:")])
    if icon and (webapks()-prior_packages):
        snap("home",icon);tap(icon)
        report["launcherTap"]=True
        state=adb("shell","dumpsys","activity","activities").decode(errors="replace")
        report["standaloneActivityObserved"]=any(re.search(r"org\.chromium\.webapk\.|WebappActivity|WebApkActivity",line,re.I) for line in state.splitlines() if re.search(r"topResumedActivity|mResumedActivity",line))
        if not report["standaloneActivityObserved"]:
            (out/(prefix+"home.webp")).unlink(missing_ok=True)
            report["captured"]=[entry for entry in report["captured"] if entry["step"]!="home"]
            raise RuntimeError("The launcher icon did not open a verified standalone activity")
    else:
        report["installerSignals"]=observed_outcome()
        try:report["chromeInstallResultBuckets"]=histogram_buckets()
        except (sp.SubprocessError,ValueError):report["chromeInstallResultBuckets"]=[]
        raise RuntimeError("No verified installed TLA app was found on the launcher or in the app drawer")
except Exception as error:
    report["stopped"]=type(error).__name__+": "+str(error).splitlines()[0][:130]
(out/(prefix+"capture.json")).write_text(json.dumps(report,indent=2),encoding="utf-8")
print(json.dumps(report))
