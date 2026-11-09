"""
export_onnx.py - Export Ultralytics YOLO model to ONNX with opset 17, sidecar .classes.json,
and ONNX Runtime dummy tensor verification.
"""
import os
import sys
import json
import argparse
import numpy as np
from pathlib import Path
from ultralytics import YOLO

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")

def export_model_to_onnx(model_path: str, out_onnx: str, imgsz: int = 640):
    print(f"\n[EXPORT] Loading model from: {model_path}")
    model = YOLO(model_path)

    out_path = Path(out_onnx).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)

    print(f"[EXPORT] Exporting to ONNX (opset=17, dynamic=False, simplify=True, imgsz={imgsz})...")
    exported_file = model.export(
        format="onnx",
        imgsz=imgsz,
        opset=17,
        dynamic=False,
        simplify=True,
        half=False
    )

    # Move or copy to requested out_path if different
    exported_path = Path(exported_file).resolve()
    if exported_path != out_path:
        import shutil
        shutil.copy2(exported_path, out_path)
        print(f"[EXPORT] Copied ONNX to {out_path}")

    # Extract class names and write sidecar .classes.json
    classes_json_path = out_path.with_name(out_path.stem.replace("_yolov8n", "").replace("_yolov8", "") + ".classes.json")
    # Also support exact match prefix
    names_dict = model.names
    classes_list = [names_dict[i] for i in range(len(names_dict))]

    with open(classes_json_path, "w", encoding="utf-8") as f:
        json.dump(classes_list, f, indent=2)
    print(f"[EXPORT] Sidecar class definitions written to: {classes_json_path}")
    print(f"[EXPORT] Classes ({len(classes_list)}): {classes_list}")

    # Step 6: Verify the export with onnxruntime
    print("[EXPORT] Verifying exported ONNX model with ONNX Runtime...")
    try:
        import onnxruntime as ort
        session = ort.InferenceSession(str(out_path), providers=["CPUExecutionProvider"])
        input_info = session.get_inputs()[0]
        output_info = session.get_outputs()[0]

        dummy_input = np.zeros((1, 3, imgsz, imgsz), dtype=np.float32)
        outputs = session.run([output_info.name], {input_info.name: dummy_input})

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
            print(f"[NOTICE] Model size ({file_size_mb:.2f} MB) exceeds 8 MB.")
            print("         For edge browser performance, consider quantizing:")
            print(f"         python training/scripts/quantize_int8.py --model {out_path}\n")
        else:
            print("[EXPORT] ✅ Model size is well within edge/browser limits (<8 MB).\n")

    except Exception as e:
        print(f"[ERROR] ONNX verification failed: {e}", file=sys.stderr)
        raise

    return out_path, classes_json_path

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Export YOLO model to ONNX with sidecar JSON and ORT verification")
    parser.add_argument("--model", type=str, required=True, help="Path to .pt checkpoint")
    parser.add_argument("--out", type=str, required=True, help="Destination .onnx path")
    parser.add_argument("--imgsz", type=int, default=640, help="Image size (default: 640)")
    args = parser.parse_args()

    export_model_to_onnx(args.model, args.out, args.imgsz)
