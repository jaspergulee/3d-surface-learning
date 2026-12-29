"""Use index.html the way a visitor would and check what it does.

    python demo/tests/check_page.py                      # needs playwright and Chrome, about a minute
    python demo/tests/check_page.py touch                # only the checks whose name contains "touch"
    python demo/tests/check_page.py --browser webkit     # the engine of Safari, after: playwright install webkit

Every check opens the page by itself. Three run at a time. A check also fails when the page logs
an error or a warning, or asks the network for anything.
"""

import argparse
import asyncio
import json
import sys
import time
from pathlib import Path

from playwright.async_api import TimeoutError, async_playwright

PAGE = Path(__file__).resolve().parents[2] / "docs" / "index.html"
DESKTOP = {"viewport": {"width": 1440, "height": 900}}
PHONE = {
    "viewport": {"width": 390, "height": 844},
    "has_touch": True,
    "is_mobile": True,
    "device_scale_factor": 2,
}
STEPS = {"voting": 4, "design": 6}
ALL, TOGETHER = (
    9,
    10,
)  # steps of Results after the nine landmarks: a look at all of them, and all of them at once
SHOWN = 5  # examples of each demo tab
BROWSERS = {
    "chrome": (
        "chromium",
        {"channel": "chrome", "args": ["--enable-gpu", "--ignore-gpu-blocklist"]},
    ),
    "webkit": ("webkit", {}),
    "firefox": ("firefox", {}),
}
# where a point of the scene is on the page
SPOT = "p => { const q = app.stage.project(p), b = app.stage.host.getBoundingClientRect(); return [q.x + b.left, q.y + b.top]; }"


async def frames(page, n=4):
    """Wait until the page has drawn a few more pictures, however fast the browser draws."""
    await page.evaluate(
        "n => new Promise(done => { const next = () => (n-- ? requestAnimationFrame(next) : done()); next(); })",
        n,
    )


async def settle(page, ms=0):
    await page.wait_for_function("!app.stage.flight")
    await frames(page)
    await page.wait_for_timeout(ms)


async def freeze(page, tab, step, share=1.0, example=0):
    """Jump to a moment of a step's animation (1: its end) and hold it there."""
    await page.evaluate(
        "([tab, step, share, i]) => { if (app.tab !== tab) app.open(tab, 0); if (app.shown !== i) app.load(i); app.go(step, 0); app.playing = false; app.clock = share * app.seconds; app.pose(); }",
        [tab, step, share, example],
    )
    await frames(page)


async def shown(page):
    """Which panel is visible, which tab is marked, and the step in progress."""
    return await page.evaluate(
        "() => [[...document.querySelectorAll('main > section')].filter(s => !s.hidden).map(s => s.id).join(), document.querySelector('[role=tab][aria-selected=true]').dataset.tab, app.step]"
    )


async def label(page, text):
    """The labels on the stage that contain a text."""
    return await page.evaluate(
        "t => [...document.querySelectorAll('.tags span')].filter(e => e.style.opacity > 0.5 && e.textContent.includes(t)).map(e => e.textContent)",
        text,
    )


async def clashes(page, moment):
    """Labels, names and speech bubbles that are cut off, cover each other or the start of the arrow, or say NaN."""
    return await page.evaluate(
        """moment => {
          const { host } = app.stage, area = host.getBoundingClientRect(), top = Math.max(60, area.top), out = [], words = document.createRange(), place = e => (words.selectNodeContents(e), words.getBoundingClientRect());
          const list = [...host.querySelectorAll(".tags > *")].filter(e => e.style.opacity > 0.5).map(e => [e.textContent, e.getBoundingClientRect()]);
          if (host.classList.contains("two")) list.push(...[...host.querySelectorAll(".pair p")].map(e => [e.textContent, place(e)]));
          for (const [text, b] of list) if (/NaN|undefined/.test(text) || !(b.left > 0) || b.right > area.right || b.bottom > area.bottom || b.top < top) out.push(`${moment}: "${text}" at ${b.left.toFixed()},${b.top.toFixed()}`);
          list.forEach(([a, p], i) => list.slice(i + 1).forEach(([b, q]) => {
            const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
            if (w > 0 && h > 0) out.push(`${moment}: "${a}" and "${b}" overlap by ${w.toFixed()} x ${h.toFixed()} px`);
          }));
          if (app.demo.start.visible) {
            const p = app.stage.project(app.demo.start.position), x = p.x + area.left, y = p.y + area.top;
            for (const [text, b] of list) if (x > b.left - 3 && x < b.right + 3 && y > b.top - 3 && y < b.bottom + 3) out.push(`${moment}: "${text}" covers the start`);
          }
          return out;
        }""",
        moment,
    )


async def hint(page):
    """What the speech bubble of the first screen says, or nothing while it is away."""
    return await page.evaluate("document.querySelector('#hint.on')?.innerText ?? ''")


# ---------------------------------------------------------------- the checks


async def tabs(page):
    for tab in ("voting", "design", "results", "overview"):
        await page.click(f"#tab-{tab}")
        assert await shown(page) == [tab, tab, 0], tab
        assert tab == "overview" or not await hint(page), (
            f"the hint of the first screen is still there on {tab}"
        )
        assert page.url.endswith("index.html" if tab == "overview" else "#" + tab), page.url
    await page.focus("#tab-overview")
    for tab in ("voting", "design", "results", "overview"):
        await page.keyboard.press("ArrowRight")
        assert await shown(page) == [tab, tab, 0], f"arrow key to {tab}"
        assert await page.evaluate("document.activeElement.id") == f"tab-{tab}"
    await page.keyboard.press("ArrowLeft")
    assert (await shown(page))[0] == "results"
    await page.click("#tab-overview")
    assert await page.locator("#overview button").count() == 1
    await page.click("text=See the gap")
    assert (await shown(page))[0] == "voting"
    await page.click("text=See how Surface Design solves this")
    assert (await shown(page))[0] == "design"
    await page.evaluate("location.hash = 'results'")
    await frames(page)
    assert (await shown(page))[0] == "results", "link to a tab"


async def steps(page):
    for tab, count in STEPS.items():
        await page.click(f"#tab-{tab}")
        for i in range(count):
            await page.click(f"#{tab} .steps li:nth-child({i + 1}) > button")
            assert (await shown(page))[2] == i
            await page.locator(f"#{tab} .on .more p:not([hidden])").wait_for(state="visible")
            assert await page.is_disabled(".back") == (i == 0) and await page.is_disabled(
                ".next"
            ) == (i == count - 1)
        for i in reversed(range(count - 1)):
            await page.click(".back")
            assert (await shown(page))[2] == i
        await page.click(".next")
        assert (await shown(page))[2] == 1
    # the buttons under the list do not move, neither from step to step nor from example to example
    await page.add_style_tag(content="* { transition: none !important; }")
    for w, h in ((1440, 900), (1920, 1000), (1366, 768), (1100, 640), (820, 1180)):
        await page.set_viewport_size({"width": w, "height": h})
        await page.wait_for_function("w => innerWidth === w && app.stage.width === w", arg=w)
        for tab, count in STEPS.items():
            tops = await page.evaluate(
                "([tab, count, shown]) => { app.open(tab, 0); return [...Array(shown * count).keys()].map(n => { if (n % count === 0) app.load(n / count); app.go(n % count, 0); return document.querySelector('.play').getBoundingClientRect().top; }); }",
                [tab, count, SHOWN],
            )
            assert max(tops) - min(tops) < 1.5, (
                f"{tab} at {w} x {h}: buttons move by {max(tops) - min(tops):.0f} px"
            )


async def playing(page):
    for tab, count in STEPS.items():
        await page.click(f"#tab-{tab}")
        for i in range(count):
            await page.wait_for_function(f"app.step === {i} && app.playing")
            assert await page.evaluate("app.length - app.seconds") > 1.3, (
                f"{tab} {i + 1}: the last picture is gone too soon"
            )
            await page.evaluate("app.clock = app.length - 0.05")
        await page.wait_for_function("!app.playing")  # stops after the last step
        assert (await shown(page))[2] == count - 1
        assert await page.get_attribute(".play", "aria-label") == "Play"
        await page.click(".play")
        assert (await shown(page))[2] == 0 and await page.evaluate("app.playing"), "starts again"
        await page.click(".play")
        clock = await page.evaluate("app.clock")
        await page.wait_for_timeout(200)
        assert await page.evaluate("app.clock") == clock, "pause"


async def examples(page):
    """The numbers of 270 random examples: finite, on the surface where they have to be, and the same in words and picture."""
    found = await page.evaluate(
        """() => {
          const wrong = [], bad = (ok, what) => ok || wrong.push(what), text = (id, name) => document.querySelector(`#${id} [data-live=${name}]`).textContent;
          let worst = 0;
          for (let k = 0; k < 9; k++) for (let seed = 1000; seed < 1030; seed++) {
            app.demo.choose(k, "voting", seed);
            app.demo.choose(k, "design", seed);
            app.showExample();
            const { voting: v, design: d } = app.demo.example, id = `landmark ${k + 1}, seed ${seed}: `, along = p => p.slice(1).reduce((s, q, i) => s + q.distanceTo(p[i]), 0);
            bad(text("voting", "gap") === v.gap.toFixed(2) + " mm" && text("voting", "left") === v.left.toFixed(2) + " mm", id + "voting text");
            bad(text("design", "count") == d.voters.length && text("design", "error") === d.error.toFixed(2) + " mm", id + "design text");
            bad(d.gap < 1e-5, id + `answer ${d.gap} mm off the surface`);
            bad(Math.min(...d.bary) > -1e-6 && Math.abs(d.bary.reduce((a, b) => a + b) - 1) < 1e-6, id + "weights " + d.bary);
            bad(d.tally.at(-1).distanceTo(d.arrow) < 1e-6, id + "the counted votes do not add up to the arrow");
            bad(Math.abs(along(d.roll.path) - d.arrow.length()) < 1e-4, id + `rolled ${along(d.roll.path)} instead of ${d.arrow.length()} mm`);
            bad(d.voters.length > 40 && d.voters.every(q => q.from <= 1), id + "voters");
            bad(v.rest.at(-1).distanceTo(v.mark) < 0.02 && d.rest.at(-1).distanceTo(d.mark) < 0.02 && d.before.path.at(-1).distanceTo(d.mark) < 0.02, id + "a blue line does not reach the landmark");
            worst = Math.max(worst, v.gap);
          }
          return { wrong, worst };
        }"""
    )
    assert not found["wrong"], found["wrong"][:5]


async def fixed(page):
    """Every tab opens with its own first example, whatever was shown before. "Another example" goes through the others in turn."""
    now = "[app.demo.k, app.demo.example[app.tab].seed]"
    await page.evaluate("app.landmark(2)")
    first = {}
    for tab, count in STEPS.items():
        await page.click(f"#tab-{tab}")
        first[tab] = await page.evaluate(now)
        seen = [first[tab]]
        for _ in range(SHOWN - 1):
            await page.click(f"#{tab} .steps li:nth-child({count}) > button")
            await page.click("text=Another example")
            assert (await shown(page))[2] == 0, "starts at step 1"
            seen.append(await page.evaluate(now))
        assert len({tuple(e) for e in seen}) == SHOWN, (tab, seen)
        await page.click("text=Another example")
        assert await page.evaluate(now) == first[tab], "after the last comes the first"
        await page.click("text=Another example")
    for tab in STEPS:
        await page.click(f"#tab-{tab}")
        assert await page.evaluate(now) == first[tab], f"{tab} opened again"
    await page.click("#tab-overview")
    assert await page.evaluate("app.demo.k") == 8 and not await page.evaluate("app.roll.done"), (
        "the flag is back and the marble rolls again"
    )
    await page.wait_for_function("app.roll.done")


async def labels(page):
    """Labels are finite, inside the stage and do not cover each other, in every example, on large and small screens."""
    trouble, moments = (
        [],
        [
            ("voting", 0, 0.6),
            ("voting", 1, 1),
            ("voting", 2, 1),
            ("voting", 3, 1),
            ("design", 0, 1),
            ("design", 1, 1),
            ("design", 2, 0.5),
            ("design", 2, 1),
            ("design", 3, 0.6),
            ("design", 3, 1),
            ("design", 4, 0.5),
            ("design", 4, 1),
            ("design", 5, 1),
        ],
    )
    for w, h in ((1440, 900), (1100, 640), (390, 844)):
        await page.set_viewport_size({"width": w, "height": h})
        for i in range(SHOWN):
            for tab, step, share in moments:
                await freeze(page, tab, step, share, i)
                trouble += await clashes(
                    page, f"{tab} {step + 1} at {share}, example {i + 1}, {w} x {h}"
                )
    assert not trouble, "\n    ".join(["", *trouble])


async def pair(page):
    """Step 1 of Surface Design shows the tooth twice: a straight line passes the wall, the way along the surface goes around the rim."""
    for w, h in ((1440, 900), (1100, 640), (820, 1180), (390, 844), (360, 640)):
        await page.set_viewport_size({"width": w, "height": h})
        for i in range(SHOWN):
            await freeze(page, "design", 0, 1, i)
            moment = f"{w} x {h}, example {i + 1}"
            far, near = [float(text.split()[0]) for text in await label(page, " mm")]
            assert 0.8 < near < 2.5 and far > 3 * near, (moment, far, near)
            trouble = await clashes(page, moment)
            assert not trouble, trouble
            seen = await page.evaluate(
                """() => {
                  const { stage, demo } = app, { pair } = stage.areas, { flag, mark } = demo, { inner } = demo.openWall(), gl = stage.renderer.getContext(), ratio = stage.renderer.getPixelRatio(), left = stage.host.getBoundingClientRect().left;
                  // the cut face halfway through the wall, a little beside the straight line
                  const spot = stage.project(mark.clone().lerp(inner, 0.5).add(inner.clone().sub(mark).cross(demo.wallCut.plane.normal).setLength(0.25))), top = stage.project(flag.foot.clone().addScaledVector(flag.up, flag.height * stage.unit)).y;
                  stage.draw();
                  return [0, 1].map(i => {
                    const color = new Uint8Array(4), name = document.querySelectorAll(".pair p")[i].getBoundingClientRect();
                    gl.readPixels(Math.round((spot.x + i * stage.apart) * ratio), Math.round((stage.height - spot.y) * ratio), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, color);
                    return { blue: color[2] - color[0], aside: (name.left + name.right) / 2 - left - pair.x - i * pair.apart, above: top + stage.host.getBoundingClientRect().top - name.bottom };
                  });
                }"""
            )
            assert seen[0]["blue"] < 0 and seen[1]["blue"] > 40, (
                f"{moment}: inside of the wall in both pictures {seen}"
            )
            assert all(abs(s["aside"]) < 2 and s["above"] > -2 for s in seen), (
                f"{moment}: names {seen}"
            )
            assert await page.evaluate("+document.querySelector('#tip').style.opacity") == 1, moment
    await freeze(page, "design", 1, 0.5)
    single = await page.evaluate(
        "[app.stage.apart, app.demo.tooth.u.uExact.value, app.stage.host.classList.contains('two'), +document.querySelector('#tip').style.opacity]"
    )
    assert single == [0, 0, False, 0], f"one tooth again in step 2: {single}"


async def drawn(page):
    """In every example, the lines and marks that belong to a moment are there, and those of other moments are not."""
    wanted = {
        ("voting", 0, 0.6): "swarm offsets ball",
        ("voting", 1, 0.4): "swarm ball",
        ("voting", 2, 1): "ruler ball",
        ("voting", 3, 1): "rest ball ghost",
        ("design", 0, 1): "skins routes start",
        ("design", 1, 1): "rest start",
        ("design", 2, 1): "voters votes arrows radius start wire",
        ("design", 3, 1): "voters votes main start wire",
        ("design", 4, 0.5): "ruler main gray cross start wire",
        ("design", 4, 1): "ruler way main ball gray cross start wire",
        ("design", 5, 1): "triangle shares rest ball wire",
    }
    names = sorted({n for line in wanted.values() for n in line.split()})
    for i in range(SHOWN):
        for (tab, step, share), line in wanted.items():
            await freeze(page, tab, step, share, i)
            seen = await page.evaluate(
                "names => names.filter(n => [app.demo[n]].flat().some(o => { const m = o.points ?? o.mesh ?? o.rods?.mesh ?? o; return m.visible && (m.material.opacity > 0.05 || o.points); }))",
                names,
            )
            assert sorted(line.split()) == seen, (
                f"{tab} {step + 1} at {share}, example {i + 1}: {seen}"
            )


async def slider(page):
    await page.click("#tab-design")
    await page.click("#design .steps li:nth-child(2) > button")
    await settle(page)
    box = await page.locator(".level input").bounding_box()
    y = box["y"] + box["height"] / 2
    counts = []
    await page.mouse.move(box["x"] + 8, y)
    await page.mouse.down()
    for share in (0.1, 0.5, 0.9, 1.0):
        await page.mouse.move(box["x"] + share * box["width"], y)
        await frames(page)
        counts.append(
            int(
                (await page.text_content(".level output"))
                .split(": ")[1]
                .split()[0]
                .replace(",", "")
            )
        )
    await page.mouse.up()
    assert counts == sorted(counts, reverse=True) and counts[0] > 1000 and counts[-1] == 1, counts
    assert not await page.evaluate("app.playing"), "sliding pauses the animation"
    assert await label(page, "start")
    await page.focus(".level input")
    await page.keyboard.press("Home")
    await frames(page)
    assert not await label(page, "start"), "all vertices are back"
    await page.click(".play")
    await frames(page)
    assert await page.evaluate("app.playing")


async def votes(page):
    for step in (2, 3):
        await page.click("#tab-design")
        await freeze(page, "design", step)
        await settle(page)
        inside = await page.evaluate(
            "() => { const { lens } = app.stage.areas; return app.demo.example.design.voters.map((v, i) => [i, app.stage.project(v.point)]).filter(([, p]) => Math.hypot(p.x - lens.x, p.y - lens.y) < 0.9 * lens.r).map(([i]) => i); }"
        )
        for i in (inside[0], inside[len(inside) // 2], inside[-1]):
            x, y = await page.evaluate(f"({SPOT})(app.demo.example.design.voters[{i}].point)")
            await page.mouse.move(x, y)
            await frames(page)
            weight = await page.evaluate("app.demo.example.design.voters[app.demo.vote]?.weight")
            assert weight and await label(page, f"score {weight:.2f}"), (
                f"no score for vote {i} in step {step + 1}"
            )
        await page.mouse.move(300, 850)
        await frames(page)
        assert not await label(page, "score"), "score stays after the pointer has left"


PRESSED = "[...document.querySelectorAll('#chart [aria-pressed=true]')].map(b => b.dataset.net + b.dataset.row).join()"
TOLD = "() => [...document.querySelectorAll('#tally text:not(.half)')].filter(t => t.style.opacity > 0.5).map(t => t.textContent)"


async def results(page):
    """The chart and what a click on each of its rows shows: every marble as far from its landmark as the model is on average."""
    saved = json.loads((PAGE.parents[1] / "demo" / "results.json").read_text())
    await page.click("#tab-results")
    assert await page.evaluate(PRESSED) == "diffusionnetdesign", "shown first"
    low, high = [
        100 * (1 - saved[net]["design"]["mean"] / saved[net]["voting"]["mean"])
        for net in ("diffusionnet", "pointnet")
    ]
    assert await page.locator("#results .facts dd").all_inner_texts() == [
        "0 mm",
        f"{saved['diffusionnet']['design']['mean']:.2f} mm",
        f"{low:.0f}–{high:.0f}%",
    ]
    data = await page.evaluate(
        "[...document.querySelectorAll('#chart button')].map(b => [b.dataset.net, b.dataset.row])"
    )
    assert len(data) == 6
    for net, row in data:
        real, name = saved[net][row], f"{net} {row}"
        await page.click(f"#chart [data-net={net}][data-row={row}]")
        assert (
            await page.evaluate(PRESSED) == net + row
            and (await shown(page))[2] == TOGETHER
            and await page.evaluate("app.playing")
        ), name
        await page.evaluate("app.clock = app.length - 0.05")
        await page.wait_for_function("!app.playing")
        await settle(page, 350)
        assert await page.evaluate(TOLD) == [
            f"average error {real['mean']:.3f} mm",
            f"{real['gap']:.2f} mm off the surface" if real["gap"] else "0 mm off the surface",
        ], name
        seen = await page.evaluate(
            """() => app.demo.results.places.map(m => {
              const { method, answers } = app.demo.results, design = method === "design", a = answers[m.k], ball = design ? m.ball : m.gray, out = p => app.surface.nearest(p).distance;
              return { far: m.touch.distanceTo(m.mark), off: out(m.touch), low: ball.position.distanceTo(m.touch) / ball.scale.x, visible: ball.visible && !(design ? m.gray : m.ball).visible, disc: app.demo.results.discs[m.k], home: m.rest.mesh.visible,
                start: design && [a.p0.distanceTo(m.mark), a.heat[a.start], Math.max(...a.heat), a.roll.point.distanceTo(m.touch)], dot: (() => { const { places, left, mm } = app.demo.results.tally; return (places[m.k].x - left) / mm; })() };
            })"""
        )
        for k, (s, error) in enumerate(zip(seen, real["each"])):
            moment = f"{name}, landmark {k + 1}: {s}"
            assert (
                abs(s["far"] - error) < 0.004
                and abs(s["disc"] - error) < 1e-6
                and abs(s["dot"] - error) < 1e-6
            ), moment
            assert (
                abs(s["off"] - real["gap"]) < (0.02 if real["gap"] else 2e-3)
                and abs(s["low"] - 1) < 1e-3
            ), moment  # the lowest point of the marble is the answer
            assert s["visible"] and s["home"], moment
            assert row != "design" or (
                s["start"][0] > error + 0.25
                and s["start"][1] == s["start"][2]
                and s["start"][3] < 1e-6
            ), moment
        # under the pointer a number says which landmark it belongs to
        x, y = await page.evaluate(f"({SPOT})(app.surface.point(app.surface.marks[4]))")
        await page.mouse.move(x, y)
        await frames(page)
        assert await label(page, "landmark") == [f"landmark 5: {real['each'][4]:.2f} mm"], name
        await page.mouse.move(300, 850)
        await frames(page)
        assert not await label(page, "landmark"), name


async def tour(page):
    """Results opens with one landmark after the other. A click or a drag on the tooth stops it, the button goes on."""
    await page.click("#tab-results")
    assert await page.evaluate("app.playing") and (await shown(page))[2] == 0
    visited = []
    for i in range(ALL):
        await page.wait_for_function(f"app.step === {i} && app.playing")
        k = await page.evaluate("app.demo.k")
        visited.append(k)
        assert (await page.evaluate(TOLD))[0] == f"landmark {k + 1}"
        for share, phase, lens in (
            (0.35, "score", False),
            (0.6, "start", True),
            (0.69, "arrow", True),
            (0.8, "roll", True),
            (0.97, None, True),
        ):
            await freeze(page, "results", i, share)
            seen = await page.evaluate(
                """() => { const { results: r, tooth } = app.demo, m = r.places[app.demo.k], u = tooth.u;
                  return { phase: document.querySelector("#tally .on")?.textContent ?? null, lens: !!app.stage.state.lens, heat: u.uHeat.value > 0.5, cut: u.uCut.value > 0, start: m.start.visible, arrow: r.arrows.group.children[0].visible, ball: m.ball.visible, home: m.rest.mesh.visible, others: r.places.filter(o => o !== m && o.ball.visible).length }; }"""
            )
            shows = {
                "score": "heat",
                "start": "heat cut start",
                "arrow": "cut start arrow ball",
                "roll": "cut start arrow ball",
                None: "cut ball home",
            }[phase].split()
            assert seen["phase"] == phase and seen["lens"] == lens and seen["others"] == i, (
                i,
                share,
                seen,
            )
            assert sorted(shows) == sorted(
                n for n in ("heat", "cut", "start", "arrow", "ball", "home") if seen[n]
            ), (i, share, seen)
        said = await label(page, " mm")
        assert said == [f"{await page.evaluate('app.demo.results.row.each[app.demo.k]'):.2f} mm"], (
            i,
            said,
        )
        assert (
            await page.evaluate(
                "[...document.querySelectorAll('#tally .marble')].filter(c => +c.style.opacity).length"
            )
            == i + 1
        ), "marbles on the ruler"
        await page.evaluate("app.playing = true; app.clock = app.length - 0.05")
    assert sorted(visited) == list(range(9)), visited
    await page.wait_for_function(f"app.step === {ALL}")
    await page.evaluate("app.clock = app.length - 0.05")
    await page.wait_for_function("!app.playing")  # stops after the look at all nine
    await settle(page)
    assert (await page.evaluate(TOLD))[0] == "average error 0.311 mm"
    assert await page.evaluate(
        "document.querySelectorAll('#stage .play').length === 1 && document.querySelector('.play').getAttribute('aria-label') === 'Play'"
    )
    await page.click(".play")
    assert (await shown(page))[2] == 0 and await page.evaluate(
        "app.playing && app.demo.results.discs.every(r => r === 0)"
    ), "starts again"
    # stop and go on
    await settle(page)
    x, y = await page.evaluate("[app.stage.areas.full.x, app.stage.areas.full.y]")
    for how in ("click", "drag", "key"):
        assert await page.evaluate("app.playing"), how
        if how == "click":
            await page.mouse.click(x, y)
        elif how == "drag":
            await settle(page)
            await page.mouse.move(x, y)
            await page.mouse.down()
            await page.mouse.move(x + 90, y + 10, steps=4)
            await page.mouse.up()
        else:
            await page.focus("#stage")
            await page.keyboard.press("ArrowRight")
        clock = await page.evaluate("app.clock")
        await page.wait_for_timeout(150)
        assert (
            not await page.evaluate("app.playing") and await page.evaluate("app.clock") == clock
        ), f"{how} does not stop the tour"
        await page.click(".play")
    await page.evaluate("app.go(9, 0); app.clock = 99")
    await page.wait_for_function("!app.playing")
    await page.mouse.click(x, y)
    assert not await page.evaluate("app.playing"), "nothing happens after the end"


async def nine(page):
    """On Results nothing is cut off or covered, under the lens and at the end, on large and small screens."""
    trouble, rows = (
        [],
        [
            [net, row]
            for net in ("diffusionnet", "pointnet")
            for row in ("voting", "snapped", "design")
        ],
    )
    for w, h in (
        (1440, 900),
        (1366, 625),
        (1100, 640),
        (2200, 1200),
        (820, 1180),
        (390, 844),
        (360, 640),
    ):
        await page.set_viewport_size({"width": w, "height": h})
        await page.wait_for_function(
            "w => innerWidth === w && app.stage.width === app.stage.host.clientWidth", arg=w
        )
        await page.evaluate("app.open('results', 0)")
        for i in range(ALL):
            await freeze(page, "results", i, 1)
            moment = f"stop {i + 1}, {w} x {h}"
            trouble += await clashes(page, moment)
            trouble += await page.evaluate(
                """moment => {
                  const { stage, demo } = app, { lens } = stage.state, m = demo.results.places[demo.k], area = stage.host.getBoundingClientRect(), out = [], bar = document.querySelector(".scale").getBoundingClientRect(), [b] = [...document.querySelectorAll(".tags span")].filter(e => e.style.opacity > 0.5).map(e => e.getBoundingClientRect());
                  const spot = p => { const q = stage.project(p); return [q.x + area.left, q.y + area.top]; }, far = (x, y) => Math.hypot(x - lens.x - area.left, y - lens.y - area.top);
                  if ([[b.left, b.top], [b.right, b.top], [b.left, b.bottom], [b.right, b.bottom]].some(([x, y]) => far(x, y) > lens.r - 1)) out.push(`${moment}: the number leaves the lens`);
                  if (Math.min(b.right, bar.right) > Math.max(b.left, bar.left) && Math.min(b.bottom, bar.bottom) > Math.max(b.top, bar.top)) out.push(`${moment}: the number covers the scale`);
                  for (const [name, p] of [["marble", m.touch], ["landmark", m.mark]]) {
                    const [x, y] = spot(p);
                    if (far(x, y) > lens.r - 12) out.push(`${moment}: the ${name} is not under the lens`);
                    if (x > b.left - 4 && x < b.right + 4 && y > b.top - 4 && y < b.bottom + 4) out.push(`${moment}: the number covers the ${name}`);
                  }
                  if (lens.x - lens.r < 0 || lens.x + lens.r > stage.width || lens.y - lens.r < 0 || lens.y + lens.r > stage.height) out.push(`${moment}: the lens is cut off`);
                  return out;
                }""",
                moment,
            )
        for row in rows:
            await page.evaluate("row => app.pick(row)", row)
            await freeze(page, "results", TOGETHER, 1)
            moment = f"{' '.join(row)}, {w} x {h}"
            trouble += await clashes(page, moment)
            trouble += await page.evaluate(
                """moment => { // the line above the tooth: button, ruler, words
                  const area = app.stage.host.getBoundingClientRect(), out = [], visible = [...document.querySelectorAll("#stage .play, #tally .ruler, #tally text:not(.half)")].filter(e => e.style.opacity !== "0").map(e => [e.getAttribute("class") || "words", e.getBoundingClientRect()]), left = innerWidth > 1020 ? document.querySelector("main").getBoundingClientRect().right : 0;
                  for (const [name, b] of visible) if (b.left < left + 8 || b.right > area.right - 8 || b.top < area.top - 1) out.push(`${moment}: ${name} is cut off at ${b.left.toFixed()}-${b.right.toFixed()}`);
                  const [button] = visible.filter(([name]) => name === "play"), [ruler] = visible.filter(([name]) => name === "ruler"), words = visible.filter(e => e !== button && e !== ruler);
                  if (button[1].right + 6 > ruler[1].left || words.some(([, b]) => ruler[1].right + 6 > b.left)) out.push(`${moment}: button, ruler and words are too close`);
                  if (words.length !== 2) out.push(`${moment}: ${words.length} lines of words`);
                  return out;
                }""",
                moment,
            )
    assert not trouble, "\n    ".join(["", *trouble])


async def rolling(page):
    assert not await hint(page), "the hint waits for the first roll"
    await page.wait_for_function("app.roll?.done")
    await frames(page)
    assert "Click the tooth" in await hint(page)
    flag = await page.evaluate("app.demo.mark.toArray()")
    for how in ("click", "Enter"):
        await settle(page)
        if how == "click":
            await page.mouse.click(1000, 700)
        else:
            await page.focus("#stage")
            await page.keyboard.press("Enter")
        await page.wait_for_function("app.roll?.done")
        along, straight = await page.evaluate(
            "[app.roll.track.length, app.roll.track.ground[0].distanceTo(app.roll.track.ground.at(-1))]"
        )
        assert along >= straight - 0.02 and along > 0.5, (along, straight)
        end = await page.evaluate("app.roll.track.ground.at(-1).toArray()")
        assert sum((a - b) ** 2 for a, b in zip(end, flag)) < 0.02**2, (
            "the marble does not end at the flag"
        )
        await frames(page)
        assert "Click a blue dot" in await hint(page)
    # turn by keyboard and by mouse
    before = await page.evaluate("app.stage.camera.position.toArray()")
    await page.keyboard.press("ArrowRight")
    after = await page.evaluate("app.stage.camera.position.toArray()")
    assert before != after
    await page.mouse.move(1000, 500)
    await page.mouse.down()
    await page.mouse.move(1150, 480, steps=5)
    await page.mouse.up()
    assert await page.evaluate("app.stage.camera.position.toArray()") != after
    # a blue dot moves the flag
    for k in range(9):
        seen = await page.evaluate(
            "k => { const p = app.surface.point(app.surface.marks[k]), n = app.surface.normal(app.surface.marks[k]); return n.dot(app.stage.camera.position.clone().sub(p).normalize()); }",
            k,
        )
        if k == await page.evaluate("app.demo.k") or seen < 0.45:
            continue
        x, y = await page.evaluate(f"k => ({SPOT})(app.surface.point(app.surface.marks[k]))", k)
        await page.mouse.click(x, y)
        assert await page.evaluate("app.demo.k") == k, f"dot of landmark {k + 1}"
        await settle(page)
        assert not await hint(page), "nothing left to try"
        break
    else:
        raise AssertionError("no dot in view")


async def sizes(page):
    for tab in ("overview", "voting", "design", "results"):
        for w, h in (
            (1440, 900),
            (1366, 625),
            (1100, 640),
            (820, 1180),
            (390, 844),
            (360, 640),
            (2200, 1200),
            (1440, 900),
        ):
            await page.set_viewport_size({"width": w, "height": h})
            if (await shown(page))[0] != tab:
                await page.click(f"#tab-{tab}")
            try:  # the canvas follows the window
                await page.wait_for_function(
                    "w => innerWidth === w && ['clientWidth', 'clientHeight'].every(side => Math.abs(app.stage.renderer.domElement[side] - app.stage.host[side]) <= 1)",
                    arg=w,
                )
            except TimeoutError:
                raise AssertionError(f"{tab} at {w} x {h}: the canvas keeps its old size")
            await frames(page, 2)
            wide = await page.evaluate("document.scrollingElement.scrollWidth - innerWidth")
            assert wide <= 0, f"{tab} at {w} x {h}: {wide} px too wide"
            if w > 1020:  # the text column ends above the footer
                low = await page.evaluate(
                    "Math.max(...[...document.querySelectorAll('main > section:not([hidden]) *, .player:not([hidden]) *')].filter(e => e.checkVisibility({ visibilityProperty: true })).map(e => e.getBoundingClientRect().bottom)) - document.querySelector('footer').getBoundingClientRect().top"
                )
                assert low <= 0, f"{tab} at {w} x {h}: text runs {low:.0f} px into the footer"
            if tab == "overview":
                await page.wait_for_function("app.roll?.done")
                away = await page.evaluate(
                    "(() => { const b = document.querySelector('#hint').getBoundingClientRect(), a = app.stage.host.getBoundingClientRect(); return Math.max(a.left - b.left, a.top - b.top, b.right - a.right, b.bottom - a.bottom); })()"
                )
                assert await hint(page) and away <= 0, f"hint at {w} x {h}: {away:.0f} px outside"


async def calm(page):
    """With reduced motion every step shows its last picture and nothing plays by itself."""
    assert await page.evaluate("app.roll.done || app.roll.ms === 1")
    for tab, count in STEPS.items():
        await page.click(f"#tab-{tab}")
        for i in range(count):
            await page.click(f"#{tab} .steps li:nth-child({i + 1}) > button")
            assert not await page.evaluate("app.playing || !!app.stage.flight")
            assert await page.evaluate("app.stage.state.twin") == (tab == "design" and i == 0)
        value = await page.evaluate(
            "app.demo.example.%s" % ("voting.left" if tab == "voting" else "design.error")
        )
        await frames(page)
        assert await label(page, f"{value:.2f} mm")
    await page.click("#tab-results")
    for error in ("0.311", "0.463"):
        await frames(page)
        assert not await page.evaluate(
            "app.playing || !!app.stage.flight"
        ) and not await page.is_visible(".play")
        assert (await page.evaluate(TOLD))[0] == f"average error {error} mm"
        await page.click("#chart button")


async def touch(page):
    stage = await page.locator("#stage").bounding_box()
    await page.wait_for_function("app.roll?.done")
    await page.touchscreen.tap(
        stage["x"] + stage["width"] * 0.6, stage["y"] + stage["height"] * 0.7
    )
    assert not await page.evaluate("app.roll.done"), "a tap rolls the marble"
    assert (
        await page.evaluate("getComputedStyle(app.stage.renderer.domElement).touchAction")
        == "pan-y"
    ), "a swipe up or down scrolls the page"
    await page.tap("#tab-design")
    await freeze(page, "design", 2)
    await settle(page)
    x, y = await page.evaluate(f"({SPOT})(app.demo.example.design.voters[30].point)")
    await page.touchscreen.tap(x, y)
    await frames(page)
    assert await label(page, "score"), "a tap shows the score of a vote"
    await page.touchscreen.tap(stage["x"] + 12, stage["y"] + stage["height"] - 12)
    await frames(page)
    assert not await label(page, "score")
    await page.tap("#tab-results")
    for playing in (False, True):
        await page.touchscreen.tap(
            stage["x"] + stage["width"] / 2, stage["y"] + stage["height"] / 2
        )
        assert await page.evaluate("app.playing") == playing, (
            "a tap stops the tour, another one goes on"
        )
    await page.tap("#chart button")
    assert (await shown(page))[2] == TOGETHER


async def linked(page):
    assert await shown(page) == ["design", "design", 0]


async def without_webgl(page):
    assert await page.evaluate(
        "[...document.querySelectorAll('main > section')].every(s => s.checkVisibility())"
    )
    assert await page.evaluate("document.querySelectorAll('#chart button').length") == 6
    assert "NaN" not in await page.inner_text("main") and " mm" in await page.text_content(
        "#voting [data-live=gap]"
    )
    await page.click("#chart button")


CHECKS = {
    tabs: {},
    steps: {},
    playing: {},
    drawn: {},
    pair: {},
    fixed: {},
    examples: {},
    labels: {},
    slider: {},
    votes: {},
    results: {},
    tour: {},
    nine: {},
    rolling: {},
    sizes: {},
    touch: PHONE,
    calm: {"reduced_motion": "reduce"},
    linked: {"path": "#design"},
    without_webgl: {"webgl": False},
}


async def run(browser, turn, check, options):
    options = {**DESKTOP, **options}
    path, webgl = options.pop("path", ""), options.pop("webgl", True)
    async with turn:
        start, problems = time.time(), []
        context = await browser.new_context(**options)
        page = await context.new_page()
        page.set_default_timeout(
            15000 if browser.browser_type.name == "chromium" else 45000
        )  # the others draw without the graphics card here
        page.on(
            "console",
            lambda m: (
                m.type in ("error", "warning") and problems.append(f"{m.type}: {m.text[:300]}")
            ),
        )
        page.on("pageerror", lambda e: problems.append(f"error: {str(e)[:300]}"))
        page.on(
            "request",
            lambda r: (
                r.url.startswith(("file:", "data:", "blob:"))
                or problems.append(f"request: {r.url}")
            ),
        )
        if not webgl:
            await page.add_init_script("HTMLCanvasElement.prototype.getContext = () => null")
        try:
            await page.goto(PAGE.as_uri() + path)
            await page.wait_for_function(
                "window.app?.ready" if webgl else "document.body.classList.contains('plain')"
            )
            await check(page)
        except Exception as e:  # noqa: BLE001, a failed check must not stop the others
            problems.append(f"{type(e).__name__}: {e}")
        await context.close()
        print(
            f"{'ok  ' if not problems else 'FAIL'} {check.__name__} ({time.time() - start:.0f} s)",
            *problems,
            sep="\n    " if problems else "",
        )
        return not problems


async def main(wanted, engine):
    kind, options = BROWSERS[engine]
    async with async_playwright() as p:
        browser = await getattr(p, kind).launch(**options)
        turn = asyncio.Semaphore(3)
        passed = await asyncio.gather(
            *(run(browser, turn, c, o) for c, o in CHECKS.items() if wanted in c.__name__)
        )
        await browser.close()
    print(f"{sum(passed)} of {len(passed)} checks passed")
    return all(passed)


if __name__ == "__main__":
    ask = argparse.ArgumentParser()
    ask.add_argument("name", nargs="?", default="")
    ask.add_argument("--browser", choices=BROWSERS, default="chrome")
    given = ask.parse_args()
    sys.exit(not asyncio.run(main(given.name, given.browser)))
