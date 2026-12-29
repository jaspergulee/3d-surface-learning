# The demo page

`docs/index.html` is a single file. It needs neither a server nor an internet connection.

| Tab | What it shows |
|---|---|
| Overview | Click the tooth and the marble rolls to the landmark along the surface. Click a blue dot to move the landmark |
| Offset voting | Every vertex votes, the votes are averaged, and the average floats off the surface |
| Surface Design | Scores, start, votes within 1 mm, weighted mean, roll, triangle with three weights |
| Results | The errors of both methods with PointNet and DiffusionNet, one landmark after the other |

## What is measured and what is simulated

- The tooth is made from formulas by `make_tooth.py`. No scan is used or included.
- The numbers on Results were measured on 100 scans of lower first molars with nine landmarks each, in 5-fold cross-validation. They are stored in `results.json`.
- The predictions in the tabs Offset voting and Surface Design are simulated in `web/predict.js`. Their averages match those of the trained PointNet models, and `tests/check_simulation.py` prints both side by side.
- Each of these two tabs has five fixed examples. Their final errors are like those on the real scans. What a step is about is larger than usual, so that it can be seen: a gap of 0.28 mm in the first example of offset voting (average 0.17 mm), and in Surface Design a start 0.70 to 0.78 mm from the landmark (average 0.42 mm). The text on the page gives the averages.
- On the tooth of Results every marble stops at the average error of its landmark with the chosen method and network. The directions are made up. With Surface Design the marble starts about 0.4 mm farther from the landmark than it stops, so that the roll can be seen. On the real scans this difference is smaller: 0.02 mm with DiffusionNet and 0.06 mm with PointNet.
- The two pictures in step 1 of Surface Design show exact distances on the demo tooth, not predictions. Offset voting itself gives no scores. The right picture shows the distance its offsets work with, a straight line through space. The speech bubble there rests on the 100 scans: with the straight distance 31% of the scored area lies on the inner face of the tooth, along the surface 3%.

## Changing the page

Words are in `web/page.html`, colors and sizes in `web/style.css`. How long a step stays is set by `PACE`, `REST`, `DESIGN_EXTRA` and `TOUR` at the top of `web/main.js`. After a change, build the page again. This needs Python only.

    python demo/build.py

| File in `web` | Content |
|---|---|
| `surface.js` | Distances along the surface, straight walks on it, closest points |
| `predict.js` | Simulated network outputs and the two ways of turning them into an answer |
| `stage.js` | Camera, light, lens and the parts of the pictures |
| `scenes.js` | What is drawn at every moment of every step |
| `results.js` | The same for Results: nine answers at the average distance, and the ruler |
| `main.js` | Tabs, steps, playback, clicks |

`docs/preview.jpg` is the picture that appears when the link of the page is shared.

## Checks

They need `pip install -e ".[demo]"` and Chrome.

    python demo/tests/check_page.py          # uses the page like a visitor, 19 checks
    python demo/tests/check_surface.py       # geometry against pygeodesic, potpourri3d and trimesh
    python demo/tests/check_simulation.py    # simulated predictions against the trained models
    python demo/tests/pick_examples.py       # are the examples clear in every step, and which others would be

## Licenses

three.js (MIT, `web/vendor/LICENSE`). Fredoka and Wanted Sans (SIL Open Font License 1.1, `web/fonts`).
