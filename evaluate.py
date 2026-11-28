import argparse
import json
from pathlib import Path
from core.level1 import parse_tire_code
from core.level2 import read_tire_sidewall


def main():
    parser = argparse.ArgumentParser(description="Script de corrección automática Rodi Vision")
    parser.add_argument("--level", type=int, required=True, choices=[1, 2, 3], help="Nivel a evaluar (1, 2 o 3)")
    parser.add_argument("--input", type=str, required=True, help="Texto (N1) o ruta a imagen/carpeta (N2, N3)")
    args = parser.parse_args()

    if args.level == 1:
        result = parse_tire_code(args.input)
        print(result.model_dump_json(indent=2))

    elif args.level == 2:
        p = Path(args.input)
        files = [p] if p.is_file() else sorted([f for f in p.iterdir() if f.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"}])
        outputs = []
        for f in files:
            res = read_tire_sidewall(str(f))
            outputs.append({"file": f.name, **res.model_dump()})
        print(json.dumps(outputs if len(outputs) > 1 else outputs[0], indent=2, ensure_ascii=False))

    elif args.level == 3:
        raise NotImplementedError("Pendiente de conectar core/level3.py")


if __name__ == "__main__":
    main()