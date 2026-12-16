# Vision Max quality checks

[Download the pack](https://github.com/begoneBOT/MunchKit/releases/download/vision-max-v1/MunchKit-Vision-Max.pack) · [Open MunchKit](https://begonebot.github.io/MunchKit/#background-remover)

Vision Max combines nine model choices in one local file. The first version is 773,517,335 bytes. The compact pack inside it is identical to the original [Vision download](https://begonebot.github.io/MunchKit/MunchKit-Vision.pack). Quick runs that same code and those same models.

| Tool | First choice | Other options | Output |
| --- | --- | --- | --- |
| Background remover | BiRefNet Lite at 768 px with an independent U²-Netp check | BiRefNet Lite at 512 px, U²-Netp at 320 px | Full-size transparent PNG, solid fill or grayscale mask |
| Object detector | YOLOX-X at 640 px | YOLOX-M at 640 px, YOLOX-Nano at 416 px | Annotated PNG or JSON in original pixel coordinates |
| Upscale image | Real-ESRGAN General | Real-ESRGAN x4plus for Texture, ESPCN for Quick | 2× or 4× color PNG, 3× for Quick |

## What determined the defaults

These are small comparisons of exported browser files. Scores depend on the inputs, resampling and model settings. They do not establish performance on other photos. The test photos and their masks are separate from the release.

### Enlargement

We resized a 510 × 600 crop of [Matplotlib’s Grace Hopper sample](https://github.com/matplotlib/matplotlib/blob/main/lib/matplotlib/mpl-data/sample_data/grace_hopper.jpg) and a 900 × 720 chart of colored shapes and text to one third of their dimensions using bicubic interpolation. Each setting received the same small files. To compare on one grid, we integrated the 4× results down to the original 3× reference grid by pixel area. We measured PSNR across the three sRGB channels. Higher values indicate smaller squared differences from the reference.

| Reference | Quick 3× | Natural 4× | Texture 4× |
| --- | ---: | ---: | ---: |
| Portrait | 26.79 dB | **28.27 dB** | 28.02 dB |
| Chart | 29.19 dB | **33.38 dB** | 32.30 dB |

Natural finished faster on both examples and had the smallest error. Texture remains available for visual comparison. Neither can recover the true detail of a missing original. Check small type and faces before using a result.

The workers reflect source edges, process overlapping tiles, discard the margins and correct color drift against the source twice. In 2× mode they integrate four predicted samples before rounding. A full HD test produced a 3840 × 2160 PNG. The browser retry matched the original export byte for byte.

### How much detail to keep

The **AI detail** slider mixes the predicted colors with a standard browser enlargement. It leaves the original resampled alpha in place. A test in Chrome compared downloads from the 12 pet photos listed below. We trimmed up to two pixels at the bottom and right for exact division by three, shrank each image using high-quality canvas smoothing, then compared the outputs on the same reference grid as above.

| Enlargement | Mean PSNR across 12 photos |
| --- | ---: |
| Compact Quick 3× | 24.21 dB |
| Natural 4× at 100% | 26.08 dB |
| Browser only at 4×, slider at 0% | 27.19 dB |
| Natural 4× at 25% | **27.38 dB** |

Natural at 100% improved on Quick for all 12 photos, though it also introduced texture. The 25% setting had the lowest pixel error in nine cases. The standard 4× enlargement won the other three. We tried several settings on these same examples when choosing the 25% suggestion. Treat it as a starting point. The 100% setting is still available as the default. Switching back to it reproduced the original 4× download byte for byte on every photo.

### Cutouts

The [PyMatting lemur](https://github.com/pymatting/pymatting/tree/6d5c4a6bed0e5672abac0bad078e594423ffe4fd/data/lemur) includes a reference opacity mask. We compared unedited PNG exports at the original 680 × 440 resolution. Mean absolute error uses a zero-to-one opacity scale. The transition column includes only pixels with reference opacity between 0.02 and 0.98. Overlap is intersection over union after thresholding both masks at 0.5.

| Setting | Total error ↓ | Transition error ↓ | Overlap ↑ |
| --- | ---: | ---: | ---: |
| Quick | 0.01114 | 0.18612 | 97.99% |
| Balanced | 0.01464 | 0.10011 | 97.01% |
| Maximum detail, Main subject | 0.01689 | **0.08928** | 96.36% |
| Maximum detail, Keep more | **0.00796** | 0.12457 | **99.05%** |

Main subject kept finer fur transitions but removed part of a perch included in the reference. Keep more adds high-confidence foreground from the compact model. This recovered much of the perch. Switching between these views does not run another model.

We also measured the retained opacity of the [transparent dice sample](https://commons.wikimedia.org/wiki/File:PNG_transparency_demonstration_1.png). Main subject removed much of the yellow die and some white dots. Overlap with the original alpha increased from 85.57% to 99.52% with Keep more. Quick reached 99.85%. The initial view favors Keep more for pictures with substantial fully transparent areas. A person can still choose Main subject for an intentional tighter cutout.

### Independent pet photos

We took the first example of each of 12 distinct breeds encountered in the [Oxford-IIIT Pet image archive](https://www.robots.ox.ac.uk/~vgg/data/pets/), before checking model outputs. This small sample was held aside while adjusting the edge filter. It is not a claim about the models’ original training data. We paired each image with its published trimap. Only known animal and background pixels count. The uncertain boundary is excluded, so this test says little about fine edges.

| Mean of 12 per-photo scores | Quick | Main subject | Keep more |
| --- | ---: | ---: | ---: |
| Foreground overlap ↑ | 92.52% | **99.12%** | 98.90% |
| Mean absolute error ↓ | 0.03570 | **0.00349** | 0.00388 |

Main subject won on eight photos. The beagle and Ragdoll accounted for much of the average improvement. Quick did better on four photos, including the British Shorthair. This is why all three views remain available.

The sample IDs were `boxer_16`, `chihuahua_165`, `pug_183`, `english_setter_1`, `english_cocker_spaniel_17`, `samoyed_39`, `Egyptian_Mau_62`, `german_shorthaired_3`, `Ragdoll_183`, `British_Shorthair_64`, `american_pit_bull_terrier_57` and `beagle_120`.

### Object labels

On [YOLOX’s street photo](https://github.com/Megvii-BaseDetection/YOLOX/blob/6ddff4824372906469a7fae2dc3206c7aa4bbaee/assets/dog.jpg), all three detectors found the dog and bicycle. Both larger detectors called the pickup a truck. Quick labeled it a car. On the [banana photo](https://commons.wikimedia.org/wiki/File:Banana-Single.jpg) all three produced a banana label. The tests used a 35% threshold and inspected downloaded JSON. A model score is not an accuracy estimate. The larger models retain the same 80 classes.

### Small objects in wide images

**Include small objects** reuses one detector session. It analyzes the whole picture, then processes overlapping crops one by one. The app maps each box into the original coordinates and suppresses duplicates. A box cut off by an interior crop edge is discarded. Boxes at the actual edges of the photo can survive. The original whole-image path is the faster default.

We placed the street and banana examples along with four pet photos onto two gray test canvases. We tracked eight specific targets per fixture, counting a located object separately from a correct class. At a 35% threshold, YOLOX-X found three of eight locations in the 2560 × 1440 composite and one of eight in the 3200 × 860 panorama in a single pass. The optional scan found all eight in each. It labeled the pickup a car on the panorama. These were deliberately small, isolated targets used during development. The test does not measure general detection accuracy.

The offline browser check also places two clocks near opposite edges, stops a scan, restarts and checks their positions in the downloaded JSON. Both the CPU and graphics runs in Chrome returned two clock boxes without duplicates.

## Running locally

Select the pack once per open tab. Automatic processing tries WebGPU when available and can retry on CPU. CPU only skips the graphics attempt. Each analysis runs in a disposable worker. The browser reads only the required model during inference, after checking the whole file in 8 MiB blocks. File ranges and verification hashes come from the application. Reload or choose Forget pack to release the selected file.

The full-file SHA-256 is `9bb122b9e7ac94948a6d24945abe9fc6f7ec3bf28c366ed659423a50d440aca4`. From a built checkout, use the following commands to verify a local file and exercise it offline.

```sh
node scripts/build-vision-max.mjs --out /path/to/MunchKit-Vision-Max.pack
AUDIT_ALL_LEVELS=1 npm run audit:vision -- /path/to/MunchKit-Vision-Max.pack
AUDIT_ENGINE=firefox AUDIT_CPU=1 npm run audit:vision -- /path/to/MunchKit-Vision-Max.pack
```

To build a separate file from the pinned upstream assets, run `node scripts/build-vision-max.mjs --fetch --out /new/path/MunchKit-Vision-Max.pack`. Use a new destination. The ordinary website build does not fetch the models.

The [builder](../scripts/build-vision-max.mjs) lists source revisions and file checksums. The pack contains the original license notices for [BiRefNet Lite and the browser exports](https://huggingface.co/clevr-tools/birefnet-lite-web), [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX), [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) with [ONNX exports by julienkay](https://huggingface.co/julienkay/Real-ESRGAN-onnx), [ONNX Runtime](https://github.com/microsoft/onnxruntime/tree/v1.22.0) and the [compact models](../scripts/build-vision.mjs).
