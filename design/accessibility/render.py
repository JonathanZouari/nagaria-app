"""python render.py : renders mockups/a11y.html into accessibility/img/*.webp (needs playwright, pillow)"""
import io, pathlib
from PIL import Image
from playwright.sync_api import sync_playwright
here = pathlib.Path(__file__).resolve().parent
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page(viewport={"width": 800, "height": 600})
    pg.goto((here.parent / "mockups/a11y.html").as_uri()); pg.evaluate("document.fonts.ready"); pg.wait_for_timeout(600)
    for el in pg.query_selector_all(".t"):
        over = el.evaluate("e=>[...e.querySelectorAll('*')].some(x=>x.scrollHeight>e.clientHeight+2&&!x.matches('.shot,svg *'))||e.scrollHeight>602||e.scrollWidth>802")
        if over: print("overflow", el.get_attribute("id"))
        Image.open(io.BytesIO(el.screenshot())).convert("RGB").save(here / "img" / (el.get_attribute("id") + ".webp"), quality=84)
    b.close()
