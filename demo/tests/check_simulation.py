"""Check that the simulated predictions are, on average, like those of the trained PointNet models.

    python demo/tests/check_simulation.py    # needs playwright, Chrome and numpy; about 10 s

60 examples for each of the nine landmarks are compared with the averages in results.json.
"""

import asyncio
import json
from pathlib import Path

import numpy as np
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
REAL = json.loads((ROOT / "results.json").read_text())["pointnet"]
RUN = """k => {
  const s = new Surface(TOOTH), rows = [];
  for (let seed = 1; seed <= 60; seed++) {
    const v = offsetVoting(s, k, seed), d = surfaceDesign(s, k, seed);
    let far = 0;
    for (let i = 0; i < s.n; i++) far += (v.votes[3 * i] - v.answer.x) ** 2 + (v.votes[3 * i + 1] - v.answer.y) ** 2 + (v.votes[3 * i + 2] - v.answer.z) ** 2;
    rows.push([v.error, v.gap, v.left, Math.sqrt(far / s.n), d.before, d.error, d.gap, d.arrow.length(), d.spread, d.voters.length]);
  }
  return rows;
}"""
# what it is, the average of the trained models, largest accepted difference
WANTED = [
    ("offset voting: error, mm", REAL["voting"]["mean"], 0.025),
    ("offset voting: gap, mm", REAL["voting"]["gap"], 0.02),
    ("offset voting: error after snapping, mm", REAL["snapped"]["mean"], 0.025),
    ("offset voting: scatter of the votes, mm", REAL["votes"]["voting_spread"], 0.4),
    ("Surface Design: error of the highest score, mm", REAL["start"], 0.025),
    ("Surface Design: error, mm", REAL["design"]["mean"], 0.025),
    ("Surface Design: gap, mm", REAL["design"]["gap"], 1e-6),
    ("Surface Design: length of the arrow, mm", REAL["votes"]["arrow"], 0.02),
    ("Surface Design: scatter of the votes, mm", REAL["votes"]["design_spread"], 0.02),
    ("Surface Design: number of votes", REAL["votes"]["design_count"], 10),
]


async def simulate(browser, turn, k):
    async with turn:
        page = await (await browser.new_context()).new_page()
        for name in ("vendor/three.js", "tooth.js", "surface.js", "predict.js"):
            await page.add_script_tag(content=(ROOT / "web" / name).read_text())
        rows = await page.evaluate(RUN, k)
        await page.close()
        return rows


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chrome")
        turn = asyncio.Semaphore(3)  # three landmarks at a time
        rows = await asyncio.gather(*(simulate(browser, turn, k) for k in range(9)))
        await browser.close()
    return np.array(rows).mean((0, 1))


wrong = 0
for (name, real, most), page in zip(WANTED, asyncio.run(main())):
    wrong += abs(page - real) > most
    print(
        f"{name:50s} page {page:7.3f}   trained models {real:6.3f}{'   DIFFERENT' if abs(page - real) > most else ''}"
    )
assert not wrong
print("ok")
