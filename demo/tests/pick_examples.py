"""Check that the examples of the demo tabs are clear in every step, and look for others.

    python demo/tests/pick_examples.py               # needs playwright and Chrome, a few seconds
    python demo/tests/pick_examples.py --seeds 2000  # also rank that many random examples of every landmark, about a minute
    python demo/tests/pick_examples.py --seeds 6000 --tab design --landmarks 1 2 3

The examples are listed in EXAMPLES in web/predict.js. Those to show are chosen by eye among the
best ranked ones.

An example qualifies when its final error is close to the averages of the trained models and its
picture is clear in every step: nothing outside the lens, and the flag covers neither marble nor
votes. Among those, the larger the differences that a step is about, the better: the gap, the way
from the start to the answer, and how far off the surface a straight flight ends. For offset voting
the examples closest to the averages are listed as well.
"""

import argparse
import asyncio
import sys
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
# Seeds whose first random numbers promise the wanted errors. Only these are simulated in full, which takes 35 ms each.
PROMISING = """seeds => {
  const within = (x, a, b) => x > a && x < b, found = [];
  for (let k = 0; k < 9; k++) {
    const voting = [], design = [];
    for (let seed = 1; seed <= seeds; seed++) {
      const v = random(9176 * (k + 1) + seed), up = v.normal((0.9 * TYPICAL.gap) / 0.798), side = [0, 1].map(() => v.normal(1.03 * perAxis(TYPICAL.snapped)));
      if (within(up, 0.12, 0.3) && within(Math.hypot(...side), 0.33, 0.5)) voting.push(seed);
      const d = random(5381 * (k + 1) + seed), miss = [0, 1].map(() => d.normal(perAxis(TYPICAL.design))), move = [0, 1].map(() => d.normal(0.92 * perAxis(TYPICAL.arrow)));
      if (within(Math.hypot(...miss), 0.2, 0.4) && within(Math.hypot(...move), 0.36, 0.78) && within(Math.hypot(miss[0] - move[0], miss[1] - move[1]), 0.48, 0.92)) design.push(seed);
    }
    found.push({ voting, design });
  }
  return found;
}"""
MEASURE = """([tab, k, seeds]) => {
  const { demo, stage } = app, rows = [], { lens } = stage.areas, small = Math.min(1, Math.max(0.62, stage.areas.full.size / 640));
  const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), away = p => apart(p, lens) / lens.r;
  /** Where things are in the picture of a step: points in px, the distance to the flag, and the size of a mark px in mm. */
  const look = step => {
    const pose = stage.goal(demo.view(tab, step)).main, mm = stage.pixel(pose.d) * small, on = p => (stage.set(stage.probe, pose), stage.project(p, stage.probe));
    demo.flag.put(demo.mark, demo.up, 118);
    const foot = on(demo.mark), top = on(demo.mark.clone().addScaledVector(demo.flag.up, 118 * mm)), right = top.x + 54 * small, low = top.y + 35 * small;
    const toFlag = p => {
      const cloth = Math.hypot(Math.max(top.x - p.x, 0, p.x - right), Math.max(top.y - p.y, 0, p.y - low)), t = Math.min(1, Math.max(0, ((p.x - foot.x) * (top.x - foot.x) + (p.y - foot.y) * (top.y - foot.y)) / (apart(foot, top) ** 2 || 1)));
      return Math.min(cloth, apart(p, { x: foot.x + t * (top.x - foot.x), y: foot.y + t * (top.y - foot.y) }));
    };
    return { on, mm, toFlag, from: pose.from, inside: Math.max(away(foot), away(top), away({ x: right, y: top.y })) };
  };
  for (const seed of seeds) {
    demo.choose(k, tab, seed);
    const e = demo.example[tab];
    if (tab === "voting") {
      const { on, mm, toFlag, inside } = look(2), marble = on(e.answer.clone().addScaledVector(e.up, 13 * mm)), below = on(e.snap.clone().addScaledVector(e.up, 13 * mm));
      rows.push({ seed, side: e.outward ? "off" : "inside", gap: e.gap, left: e.left, inside: Math.max(inside, away(marble)), flag: Math.min(toFlag(marble), toFlag(below)), apart: apart(marble, below) });
    } else {
      const before = e.before.length, arrow = e.arrow.length(), end = e.p0.clone().add(e.arrow);
      const row = { seed, before, error: e.error, arrow, lift: e.lift, inside: 0, flag: 1e3, seen: 1 }, whole = look(1);
      row.flag = whole.toFlag(whole.on(e.p0)) - 6;
      for (const step of [2, 3]) {
        const { on, toFlag, inside, from: eye } = look(step), votes = on(end), start = on(e.p0);
        row.inside = Math.max(row.inside, inside, away(votes), away(start), step === 2 ? Math.max(...e.voters.map(q => away(on(q.point)))) : 0);
        row.flag = Math.min(row.flag, toFlag(votes) - (step === 2 ? 25 : 45), toFlag(start) - 10);
        row.seen = Math.min(row.seen, e.voters.filter(q => demo.surface.normal(q.v).dot(eye) > 0.12).length / e.voters.length);
      }
      const { on, mm, toFlag, inside } = look(4), flown = on(end.clone().addScaledVector(e.n0, 17 * mm)), rolled = on(e.answer.clone().addScaledVector(demo.surface.smoothNormal(e.face, e.answer), 17 * mm)), last = look(5);
      row.apart = apart(flown, rolled) / (17 * small);
      row.inside = Math.max(row.inside, inside, away(flown), away(rolled), last.inside);
      row.flag = Math.min(row.flag, toFlag(flown) - 24, toFlag(rolled) - 20, last.toFlag(last.on(e.answer)) - 30);
      rows.push(row);
    }
  }
  return rows;
}"""


def clear(tab, r):
    """Is the final error a usual one, and the picture clear in every step?"""
    if r["inside"] > 0.97 or r["flag"] < 12:
        return False
    if tab == "voting":
        return 0.13 < r["gap"] < 0.285 and 0.36 < r["left"] < 0.48
    return (
        0.22 < r["error"] < 0.38
        and 0.5 < r["before"] < 0.9
        and r["arrow"] > 0.38
        and r["seen"] > 0.97
        and r["apart"] > 1.5
    )


def worth(tab, r):
    """How well an example shows the difference: larger is better."""
    if tab == "voting":
        return (
            (r["side"] == "off") * r["gap"] / 0.28
            + 0.5 * min(r["flag"], 60) / 60
            - 2 * abs(r["left"] - 0.42)
        )
    return (
        min(r["lift"], 0.14) / 0.14
        + 0.6 * (r["before"] - r["error"])
        + 0.4 * min(r["apart"], 3) / 3
        + 0.3 * min(r["flag"], 50) / 50
    )


async def rank(browser, turn, tab, k, seeds):
    async with turn:
        page = await browser.new_page(viewport={"width": 1440, "height": 900})
        await page.goto((ROOT.parent / "docs" / "index.html").as_uri())
        await page.wait_for_function("window.app?.ready")
        rows = await page.evaluate(MEASURE, [tab, k, seeds])
        await page.close()
        return tab, k, rows


def show(r):
    return "  ".join(
        f"{name} {value:.2f}" if isinstance(value, float) else f"{name} {value}"
        for name, value in r.items()
    )


async def main(seeds, tabs, landmarks):
    async with async_playwright() as p:
        browser = await p.chromium.launch(
            channel="chrome", args=["--enable-gpu", "--ignore-gpu-blocklist"]
        )
        page = await browser.new_page()
        for name in ("vendor/three.js", "tooth.js", "surface.js", "predict.js"):
            await page.add_script_tag(content=(ROOT / "web" / name).read_text())
        promising, chosen = await page.evaluate(PROMISING, seeds), await page.evaluate("EXAMPLES")
        await page.close()
        turn = asyncio.Semaphore(3)  # three at a time
        shown = await asyncio.gather(
            *(rank(browser, turn, tab, k, [seed]) for tab in tabs for k, seed in chosen[tab])
        )
        found = await asyncio.gather(
            *(
                rank(browser, turn, tab, k, promising[k][tab])
                for tab in tabs
                for k in landmarks
                if seeds
            )
        )
        await browser.close()
    print("on the page now")
    for tab, k, [r] in shown:
        print("   ", "ok  " if clear(tab, r) else "FAIL", f"{tab}, landmark {k + 1}: ", show(r))
    for tab, k, rows in found:
        good = [r for r in rows if clear(tab, r)]
        print(f"\n{tab}, landmark {k + 1}: {len(good)} clear examples in {seeds}")
        for r in sorted(good, key=lambda r: -worth(tab, r))[:6]:
            print("   ", show(r), f" worth {worth(tab, r):.2f}")
        for r in (
            sorted(good, key=lambda r: abs(r["gap"] - 0.168) + abs(r["left"] - 0.408))[:4]
            if tab == "voting"
            else []
        ):
            print("    usual:", show(r))
    return all(clear(tab, r) for tab, k, [r] in shown)


if __name__ == "__main__":
    ask = argparse.ArgumentParser()
    ask.add_argument("--seeds", type=int, default=0)
    ask.add_argument("--tab", choices=["voting", "design"])
    ask.add_argument("--landmarks", type=int, nargs="+", default=range(1, 10))
    given = ask.parse_args()
    sys.exit(
        not asyncio.run(
            main(
                given.seeds,
                [given.tab] if given.tab else ["voting", "design"],
                [k - 1 for k in given.landmarks],
            )
        )
    )
