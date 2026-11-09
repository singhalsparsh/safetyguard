"""
quantize_int8.py - Dynamic INT8 quantization helper using ONNX Runtime for edge deployment.
"""
import os
import argparse
from pathlib import Path

def quantize_onnx_model(input_model: str, output_model: str = None):
    in_path = Path(input_model).resolve()
    if not in_path.exists():
        raise FileNotFoundError(f"Model not found: {input_model}")

    if not output_model:
        out_path = in_path.with_name(in_path.stem + "_int8.onnx")
    else:
        out_path = Path(output_model).resolve()

    print(f"[QUANTIZE] Quantizing {in_path.name} to INT8 dynamic...")
    try:
        from onnxruntime.quantization import quantize_dynamic, QuantType

        quantize_dynamic(
            model_input=str(in_path),
            model_output=str(out_path),
            weight_type=QuantType.QUInt8
        )

        orig_size = in_path.stat().st_size / (1024 * 1024)
        new_size = out_path.stat().st_size / (1024 * 1024)

        print(f"[QUANTIZE] Successfully quantized to {out_path.name}")
        print(f"[QUANTIZE] Original size : {orig_size:.2f} MB")
        print(f"[QUANTIZE] Quantized size: {new_size:.2f} MB ({100*(1 - new_size/orig_size):.1f}% reduction)")
    except Exception as e:
        print(f"[QUANTIZE] Failed to quantize: {e}")
        raise

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="INT8 Dynamic Quantization for SafeSight ONNX Models")
    parser.add_argument("--model", type=str, required=True, help="Input .onnx model path")
    parser.add_argument("--out", type=str, default=None, help="Output .onnx model path (optional)")
    args = parser.parse_args()

    quantize_onnx_model(args.model, args.out)

