# SafeSight Model Fine-Tuning Guide

This guide describes how anyone can fine-tune both YOLOv8 models (**PPE Violation** and **Fire / Smoke Hazard Detection**) locally or in the cloud, and deploy them with zero code modifications to SafeSight.

---

## 1. Quick Local Fine-Tuning (CPU or GPU)

Fine-tune on your machine with one command:

```bash
python training/finetune_local.py \
  --data training/data/ppe.yaml \
  --base yolov8n.pt \
  --epochs 50 \
  --imgsz 640 \
  --batch 16 \
  --device cpu \
  --out web/models/ppe_yolov8n.onnx
```

### What this script does automatically:
1. Validates the dataset YAML contract (`path`, `train`, `val`, `nc`, `names`).
2. Trains YOLOv8 nano from the base checkpoint.
3. Calculates validation metrics and prints an ASCII table with precision, recall, and `mAP50`.
4. Exports directly to ONNX (`opset 17`, `simplify=True`, `dynamic=False`).
5. Generates the sidecar `web/models/ppe.classes.json` containing the class names.
6. Runs an ONNX Runtime verification pass with a dummy tensor `(1, 3, 640, 640)` to confirm deployment viability.

---

## 2. Cloud Fine-Tuning with Google Colab (Free T4 GPU)

For fast GPU training without local setup:

1. Open `training/finetune_colab.ipynb` in [Google Colab](https://colab.research.google.com).
2. Go to **Runtime → Change runtime type → T4 GPU**.
3. Run all cells in order:
   - Installs `ultralytics`, `onnxruntime`, `onnxslim`.
   - Mounts Google Drive and copies training images.
   - Validates the dataset schema.
   - Trains with CUDA acceleration (`device=0`).
   - Renders loss curves and confusion matrix inline.
   - Exports the ONNX model and sidecar `.classes.json` and automatically triggers browser downloads.
4. Place the downloaded files into `web/models/` and refresh the SafeSight dashboard.

---

## 3. Dataset Specifications

### A. PPE Dataset (`training/data/ppe.yaml`)
- **Classes (6)**: `person`, `helmet`, `vest`, `no-helmet`, `no-vest`, `goggles`.
- Base weights: Start from standard YOLOv8 nano or `wntrsldr/yolov8n-ppe-detection-6classes`.
- Class order in YAML matches the index expected by `web/js/detect.js`.

### B. Fire & Smoke Dataset (`training/data/fire.yaml`)
- **Classes (3)**: `smoke`, `fire`, `other`.
- **The "other" negative class**: Essential for zero false alarms in industrial plants. Include negative crops of orange machinery, welding sparks, high-visibility orange vests, and sunsets through plant windows.

---

## 4. Preparing Custom Camera Frames

To add frames captured from your own plant or demo cameras:

```bash
python training/scripts/prepare_dataset.py \
  --src ./my_custom_frames \
  --dst training/data/custom \
  --val-split 0.2
```

Validate dataset layout and annotations before training:

```bash
python training/scripts/validate_dataset.py --data training/data/ppe.yaml
```

---

## 5. Model Hot-Swapping Rule

SafeSight's web client (`web/js/detect.js`) **never hardcodes class names**. It dynamically loads `web/models/ppe.classes.json` and `web/models/fire.classes.json` at startup. If you add or change classes in training, the sidecar JSON updates automatically, and refreshing the browser loads the new model immediately.

