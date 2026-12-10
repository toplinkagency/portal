"""Export only named, synthetic QA frames so maintainers can review exact bytes and checksums."""
import base64, hashlib, json, re, sys
from pathlib import Path
from PIL import Image
root=Path("test-results")/("smart-native-"+sys.argv[1])
if not root.is_dir():sys.exit(0)
if sys.argv[1]=="ios":
    for p in (root/"frames").rglob("*"):
        if not p.is_file():continue
        if p.suffix.lower() not in (".png",".jpg",".jpeg",".heic"):continue
        # The XCResult attachment manifest maps UUID filenames to our own TLA step names.
        maps=list(p.parent.glob("*.json"))
        def names(v):
            if isinstance(v,list):
                for i in v:yield from names(i)
            elif isinstance(v,dict):
                if str(v.get("exportedFileName",""))==p.name:yield str(v.get("suggestedHumanReadableName",v.get("name","")))
                for i in v.values():yield from names(i)
        labels=[n for doc in maps for n in names(json.loads(doc.read_text()))]
        step=re.search(r"tla-safari-(admin|events)-(add-to-home|menu|share|more|confirm|home)",p.name+" "+" ".join(labels))
        if step:
            with Image.open(p) as im:im.convert("RGB").save(root/(step[1]+"-"+step[2]+".webp"),"WEBP",quality=84,method=6)
for file in sorted(root.glob("*.webp")):
    if not re.fullmatch(r"[a-z0-9-]+\.webp",file.name):continue
    data=file.read_bytes()
    if len(data)>250000:continue
    print("TLA_FRAME",file.name,len(data),hashlib.sha256(data).hexdigest())
    value=base64.b64encode(data).decode()
    for pos in range(0,len(value),2048):print("TLA_FRAME_DATA",file.name,pos//2048,value[pos:pos+2048])

    # A small derivative is solely for inspecting the original byte-verified frame.
    import io
    with Image.open(file) as preview:
        preview=preview.convert("RGB")
        preview.thumbnail((560,580))
        output=io.BytesIO()
        preview.save(output,"JPEG",quality=62)
        miniature=output.getvalue()
    print("TLA_REVIEW",file.name,len(miniature),hashlib.sha256(miniature).hexdigest())
    value=base64.b64encode(miniature).decode()
    for pos in range(0,len(value),2048):print("TLA_REVIEW_DATA",file.name,pos//2048,value[pos:pos+2048])
