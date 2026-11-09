"""
finetune_local.py - Local fine-tuning pipeline for SafeSight YOLOv8 models.
Follows the exact contract defined in SafeSight v2 Part B.3.
"""
import os
import sys
import yaml
import json
import argparse
import numpy as np
from pathlib import Path
from ultralytics import YOLO

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

def validate_yaml_contract(yaml_path: str):
    p = Path(yaml_path)
    if not p.exists():
        print(f"[FATAL ERROR] Dataset YAML file not found: {yaml_path}", file=sys.stderr)
        sys.exit(1)

    with open(p, "r", encoding="utf-8") as f:
        data = yaml.safe_load(f)

    if not isinstance(data, dict):
        print(f"[FATAL ERROR] Invalid YAML content in {yaml_path}", file=sys.stderr)
        sys.exit(1)

    required_keys = ["path", "train", "val", "nc", "names"]
    missing = [k for k in required_keys if k not in data]
    if missing:
        print(f"[FATAL ERROR] Missing required dataset keys {missing} in {yaml_path}! Refusing to train.", file=sys.stderr)
        sys.exit(1)

    return data

def run_pipeline(
    data_yaml: str,
    base_model: str,
    epochs: int,
    imgsz: int,
    batch: int,
    device: str,
    out_onnx: str
):
    print("=================================================================")
    print("           SAFESIGHT v2 LOCAL FINE-TUNING PIPELINE              ")
    print("=================================================================")

    # Step 1: Validate dataset YAML contract
    cfg = validate_yaml_contract(data_yaml)
    print(f"[PIPELINE] Dataset config verified: {data_yaml}")
    print(f"[PIPELINE] Classes ({cfg['nc']}): {cfg['names']}")

    # Step 2: Load base checkpoint
    print(f"[PIPELINE] Loading base checkpoint: {base_model}...")
    model = YOLO(base_model)

    # Step 3: Train model
    print(f"[PIPELINE] Starting training for {epochs} epochs (batch={batch}, imgsz={imgsz}, device={device})...")
    results = model.train(
        data=str(Path(data_yaml).resolve()),
        epochs=epochs,
        imgsz=imgsz,
        batch=batch,
        device=device,
        project="training/runs",
        name="finetune",
        exist_ok=True,
        verbose=True
    )

    # Step 4: Validate and print ASCII metrics table
    print("\n[PIPELINE] Evaluating validation metrics...")
    val_metrics = model.val(data=str(Path(data_yaml).resolve()), imgsz=imgsz, device=device)

    print("\n+-------------------------------------------------------------+")
    print("|                  VALIDATION METRICS SUMMARY                 |")
    print("+-----------------------+------------+------------+-----------+")
    print("| Class                 | Precision  | Recall     | mAP50     |")
    print("+-----------------------+------------+------------+-----------+")

    names = cfg["names"]
    names_list = [names[i] if isinstance(names, dict) else names[i] for i in range(cfg["nc"])]

    # Overall metrics
    map50 = getattr(val_metrics.box, "map50", 0.0) or 0.0
    map50_95 = getattr(val_metrics.box, "map", 0.0) or 0.0
    mp = getattr(val_metrics.box, "mp", 0.0) or 0.0
    mr = getattr(val_metrics.box, "mr", 0.0) or 0.0

    print(f"| ALL CLASSES (Overall) | {mp:>10.3f} | {mr:>10.3f} | {map50:>9.3f} |")
    print("+-----------------------+------------+------------+-----------+")

    # Per class metrics if available
    maps_per_class = getattr(val_metrics.box, "maps", None)
    if maps_per_class is not None and len(maps_per_class) > 0:
        for idx, cname in enumerate(names_list):
            cmap = maps_per_class[idx] if idx < len(maps_per_class) else 0.0
            print(f"| {cname:<21} | {'--':>10} | {'--':>10} | {cmap:>9.3f} |")
        print("+-----------------------+------------+------------+-----------+")

    print(f" Overall mAP50-95: {map50_95:.4f}")

    # Step 5: Export to ONNX with opset 17 and write sidecar .classes.json
    out_path = Path(out_onnx).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"\n[PIPELINE] Exporting to ONNX: {out_path} (opset=17, simplify=True, dynamic=False)...")
    exported_file = model.export(
        format="onnx",
        imgsz=imgsz,
        opset=17,
        dynamic=False,
        simplify=True,
        half=False
    )

    import shutil
    shutil.copy2(exported_file, out_path)

    # Sidecar .classes.json name: e.g. ppe.classes.json next to ppe_yolov8n.onnx
    stem = out_path.stem.replace("_yolov8n", "").replace("_yolov8", "")
    classes_json_file = out_path.parent / f"{stem}.classes.json"

    with open(classes_json_file, "w", encoding="utf-8") as f:
        json.dump(names_list, f, indent=2)
    print(f"[PIPELINE] Sidecar classes JSON written to: {classes_json_file}")

    # Step 6: Verify export with onnxruntime
    print("\n[PIPELINE] Verifying export with onnxruntime...")
    try:
        import onnxruntime as ort
        session = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
        input_info = session.get_inputs()[0]
        output_info = session.get_outputs()[0]

        dummy_tensor = np.zeros((1, 3, imgsz, imgsz), dtype=np.float32)
        outputs = session.run([output_info.name], {input_info.name: dummy_tensor})
        file_size_mb = out_path.stat().st_size / (1024 * 1024)

        print("\n================ ONNX VERIFICATION REPORT ================")
        print(f"  Model File   : {out_path.name}")
        print(f"  Input Name   : {input_info.name}")
        print(f"  Input Shape  : {input_info.shape}")
        print(f"  Output Name  : {output_info.name}")
        print(f"  Output Shape : {outputs[0].shape}")
        print(f"  File Size    : {file_size_mb:.2f} MB")
        print("==========================================================")

        if file_size_mb > 8.0:
            print(f"[NOTICE] Exported size ({file_size_mb:.2f} MB) > 8 MB.")
            print(f"         Suggest running: python training/scripts/quantize_int8.py --model {out_path}")
        else:
            print("[PIPELINE] ✅ ONNX model verified cleanly. Ready for edge browser deployment!\n")

    except Exception as e:
        print(f"[FATAL] ONNX verification failed: {e}", file=sys.stderr)
        sys.exit(1)

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="SafeSight v2 Local Fine-tuning Pipeline")
    parser.add_argument("--data", type=str, required=True, help="Path to dataset YAML file")
    parser.add_argument("--base", type=str, default="yolov8n.pt", help="Base checkpoint (default: yolov8n.pt)")
    parser.add_argument("--epochs", type=int, default=50, help="Training epochs (default: 50)")
    parser.add_argument("--imgsz", type=int, default=640, help="Image size (default: 640)")
    parser.add_argument("--batch", type=int, default=16, help="Batch size (default: 16)")
    parser.add_argument("--device", type=str, default="cpu", help="Compute device: cpu, 0, cuda (default: cpu)")
    parser.add_argument("--out", type=str, default="web/models/ppe_yolov8n.onnx", help="Destination ONNX path")
    args = parser.parse_args()

    run_pipeline(
        data_yaml=args.data,
        base_model=args.base,
        epochs=args.epochs,
        imgsz=args.imgsz,
        batch=args.batch,
        device=args.device,
        out_onnx=args.out
    )
