<h1 align="center">3D Surface Learning</h1>

<p align="center">
  3D deep learning for nine landmarks on a molar scan.
</p>

<p align="center">
  <a href="https://jaspergulee.github.io/3d-surface-learning/">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="assets/demo-dark.gif">
      <img src="assets/demo.gif" width="100%" alt="Two moving pictures of a molar. Left, offset voting: all vertices vote, and the average of the votes floats off the surface. Right, Surface Design: the answer starts at the highest score and rolls along the surface to the landmark.">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://jaspergulee.github.io/3d-surface-learning/"><b>Live demo</b></a>
  &nbsp;·&nbsp;
  <a href="https://jaspergulee.github.io/3d-surface-learning/slides.pdf"><b>Slides (PDF)</b></a>
</p>

## Problem

A scan of a tooth is a surface made of triangles, and a landmark is a point on it. In offset voting, a common way to find such points, every vertex guesses the landmark and the guesses are averaged. Nothing ties the average to the surface.

```math
\hat p_k = \sum_v a_k(v)\,\bigl(v + \mathbf o_k(v)\bigr) \;\notin\; \mathcal S
```

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/problem-dark.png">
  <img src="assets/problem.png" width="100%" alt="Cut through the tooth: the predicted point floats above the surface. Average distance from the surface on 100 scans: 0.17 mm with PointNet, 0.11 mm with DiffusionNet.">
</picture>

## Method

Surface Design never leaves the surface. For every landmark, the network predicts a score and an arrow at every vertex.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/predict-dark.png">
  <img src="assets/predict.png" width="100%" alt="Score: how close the landmark is, blue on the tooth. Arrow: which way the landmark lies and how far, orange arrows on the tooth.">
</picture>

```math
H_k(v) = \exp\!\left(-\frac{d_k(v)}{w}\right)
\qquad\qquad
\mathbf v_k(v) = -\,d_k(v)\,\frac{\nabla d_k(v)}{\lVert \nabla d_k(v) \rVert}
```

These are the targets in training. $`d_k(v)`$ is the exact distance from vertex $`v`$ to landmark $`k`$ along the surface, and $`w = 1.4`$ mm. Followed along the surface, a target arrow ends 0.08 mm from its landmark on average. Followed in a straight line, it ends 0.95 mm away.

Three fixed steps turn scores and arrows into a point.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/decode-dark.png">
  <img src="assets/decode.png" width="100%" alt="Start at the highest score. Vote: all vertices within 1 mm. Roll: the same length, on the surface.">
</picture>

```math
v_0 = \arg\max_v \hat H_k(v)
\qquad\quad
\mathbf t = \frac{\sum_q \hat H_k(q)\,\mathbf t_q}{\sum_q \hat H_k(q)}
\qquad\quad
\hat p_k = \exp_{v_0}(\mathbf t) \;\in\; \mathcal S
```

$`\mathbf t_q`$ leads from the start to the tip of the arrow of $`q`$. The answer is stored as one triangle and three weights, a form in which a point beside the surface cannot be written down.

## Results

100 scans of lower first molars with nine landmarks each, in 5-fold cross-validation. Every scan is tested once, by a model that has not seen it. All models had the same data and the same number of tuning trials.

Surface Design lowers the error by 23 % with PointNet and by 17 % with DiffusionNet. The settings were chosen on the test scans of the first fold. On the other 80 scans alone, the error falls by 22 % and 16 %.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/results-dark.png">
  <img src="assets/results.png" width="100%" alt="Average error. PointNet: 0.46 mm with offset voting, 0.35 mm with Surface Design. DiffusionNet: 0.38 mm with offset voting, 0.31 mm with Surface Design. Compared with PointNet and offset voting: 19 % less with DiffusionNet alone, 23 % less with Surface Design alone, 33 % less with both.">
</picture>

| Encoder | Method | Average error | 95 % interval | Within 0.5 mm | Off the surface |
|:--|:--|--:|:-:|--:|--:|
| PointNet | offset voting | 0.463 mm | 0.438 to 0.489 | 63.3 % | 0.17 mm |
| | + penalty | 0.442 mm | 0.417 to 0.470 | 68.0 % | 0.14 mm |
| | + penalty + snap | 0.399 mm | 0.374 to 0.428 | 72.8 % | 0 |
| | **Surface Design** | **0.355 mm** | 0.336 to 0.374 | **77.9 %** | **0** |
| DiffusionNet | offset voting | 0.375 mm | 0.359 to 0.392 | 79.0 % | 0.11 mm |
| | + penalty | 0.352 mm | 0.337 to 0.368 | 80.9 % | 0.08 mm |
| | + penalty + snap | 0.336 mm | 0.320 to 0.352 | 81.8 % | 0 |
| | **Surface Design** | **0.311 mm** | 0.297 to 0.325 | **84.2 %** | **0** |

Penalty: the loss also grows when the averaged point leaves the surface. Snap: the point is moved to the nearest place on the surface. For comparison, the marks of three experts lie 0.34 mm apart in another data set (Ben-Hamadou et al., 2025).

## Code

```bash
git clone https://github.com/jaspergulee/3d-surface-learning
cd 3d-surface-learning
pip install -e ".[test]"

python examples/virtual_tooth.py    # targets, votes and roll on the virtual tooth
python -m pytest                    # geometry, method and training
```

Python 3.10 to 3.13. The example and the tests take less than half a minute each on a laptop.

The scans and the models trained on them are not public. A virtual tooth, made by code, takes their place here, in the pictures above and in the demo.

To train on other scans, put them into one folder, each with its landmarks: `a.stl` and `a.json`, a list of nine points `[x, y, z]` in mm.

```bash
python train.py scans --method surface-design --encoder diffusionnet --fold 0
```

| File | Content |
|:--|:--|
| [`targets.py`](surface_learning/targets.py) | the score and the arrow a vertex learns |
| [`networks.py`](surface_learning/networks.py) | the two encoders, the head and the loss |
| [`decode.py`](surface_learning/decode.py) | start, vote and roll |
| [`surface.py`](surface_learning/surface.py) | distances, directions and straight paths on a mesh |
| [`offset_voting.py`](surface_learning/offset_voting.py) | the baseline, with penalty and snap |
| [`train.py`](train.py) | training and testing, with the tuned settings |
| [`demo/`](demo) | source of the demo page |

This is a cleaned version of the research code. With the trained models it gives the same errors on the 100 scans as the original.

## Limitations

- One kind of tooth, one person who marked it.
- No scans from another clinic yet.
- The benefit of surface distance over straight distance is not settled.

Next: public dental scans, other teeth, a second person who marks them.

## References

- Qi, Su, Mo, Guibas, 2017. [PointNet: Deep Learning on Point Sets for 3D Classification and Segmentation](https://doi.org/10.1109/CVPR.2017.16). CVPR. *Encoder.*
- Sharp, Attaiki, Crane, Ovsjanikov, 2022. [DiffusionNet: Discretization Agnostic Learning on Surfaces](https://doi.org/10.1145/3507905). ACM Transactions on Graphics 41(3). *Encoder.*
- Wei, Cui, Zhu, Yang, Zhou, Singh, Gu, Wang, 2022. [Dense representative tooth landmark/axis detection network on 3D model](https://doi.org/10.1016/j.cagd.2022.102077). Computer Aided Geometric Design 94. *Score by distance along the surface, on teeth.*
- Liu, Zhuang, Fan, Wei, Zhou, 2025. [Geodesic heatmap-based segmentation-free framework for robust tooth landmark detection](https://doi.org/10.1016/j.cag.2025.104332). Computers & Graphics 132. *Exponential form of the score.*
- Ge, Ren, Yuan, 2018. [Point-to-Point Regression PointNet for 3D Hand Pose Estimation](https://doi.org/10.1007/978-3-030-01261-8_29). ECCV. *Score and direction at every point.*
- Qi, Litany, He, Guibas, 2019. [Deep Hough Voting for 3D Object Detection in Point Clouds](https://doi.org/10.1109/ICCV.2019.00937). ICCV. *Voting.*
- Mitchell, Mount, Papadimitriou, 1987. [The Discrete Geodesic Problem](https://doi.org/10.1137/0216045). SIAM Journal on Computing 16(4). *Exact distance for the targets.*
- Crane, Weischedel, Wardetzky, 2013. [Geodesics in heat](https://doi.org/10.1145/2516971.2516977). ACM Transactions on Graphics 32(5). *Neighbors within 1 mm.*
- Akiba, Sano, Yanase, Ohta, Koyama, 2019. [Optuna: A Next-generation Hyperparameter Optimization Framework](https://doi.org/10.1145/3292500.3330701). KDD. *Tuning.*
- Ben-Hamadou et al., 2025. [Detecting Dental Landmarks from Intraoral 3D Scans: the 3DTeethLand challenge](https://arxiv.org/abs/2512.08323). arXiv. *How much experts differ.*

Thanks to Professor Yang, S., AI in Medical Informatics (AIM) Lab, Kyungpook National University.

## AI

Claude Opus 5.6 (Anthropic) was used for coding: the cleaned research code, the demo page and the documentation.

## License

[MIT](LICENSE). The parts by others keep their own: [DiffusionNet](surface_learning/diffusion_net/LICENSE) and [three.js](demo/web/vendor/LICENSE) are MIT, the fonts of the demo page are under the SIL Open Font License 1.1.
