# DiffusionNet

The encoder of Sharp, Attaiki, Crane and Ovsjanikov, "DiffusionNet: Discretization Agnostic Learning
on Surfaces", ACM Transactions on Graphics 41(3), 2022.

Source: https://github.com/nmwsharp/diffusion-net, MIT license, see `LICENSE`. It is copied here because
it is not on PyPI. Two lines are different: `geometry.py` imports `utils` from this folder, and
`utils.py` builds sparse matrices with `torch.sparse_coo_tensor`, which replaces an outdated call.
