"""src/의 조각들을 한 파일짜리 index.html로 합친다.
같은 index.html이 Claude 페이지와 일반 웹 주소(GitHub Pages 등) 양쪽에서 돌아간다. 연결 통로만 실행할 때 고른다.
사용: python3 build.py"""
import pathlib
here = pathlib.Path(__file__).parent
out = (here / "src/ui/index.src.html").read_text()
PARTS = (("/*__STAGES__*/", "src/core/stages.js"), ("/*__CORE__*/", "src/core/core.js"),
         ("/*__CONFIG__*/", "src/config/config.js"), ("/*__RELAY__*/", "src/io/relay.js"),
         ("/*__SOUND__*/", "src/io/sound.js"), ("/*__TILT__*/", "src/io/tilt.js"), ("/*__GUARD__*/", "src/ui/guard.js"),
         ("/*__PROPS__*/", "src/ui/props.js"), ("/*__UI__*/", "src/ui/ui.js"))
for mark, name in PARTS:
    code = (here / name).read_text()
    assert "</script" not in code, name + " 안에 </script 가 있으면 안 됨"
    assert out.count(mark) == 1, mark
    out = out.replace(mark, "\n" + code)
(here / "index.html").write_text(out)
print("index.html", len(out), "bytes")
