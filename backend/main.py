"""
CADDY Backend — AI CAD Generation
FastAPI + CadQuery + GPT-4o Vision
"""

from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from pydantic import BaseModel
from typing import Optional, List
import os
import json
import uuid
import subprocess
import tempfile

app = FastAPI(title="CADDY API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Directories
OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "outputs")
UPLOAD_DIR = os.path.join(os.path.dirname(__file__), "uploads")
os.makedirs(OUTPUT_DIR, exist_ok=True)
os.makedirs(UPLOAD_DIR, exist_ok=True)


# --- Models ---
class CADRequest(BaseModel):
    prompt: str
    part_type: Optional[str] = None

class CADResponse(BaseModel):
    id: str
    part_type: str
    dimensions: dict
    features: List[str]
    confidence: float
    code: str
    step_url: str
    stl_url: str


# --- CadQuery Code Templates ---
CAD_TEMPLATES = {
    "block": """
import cadquery as cq

length = {length}
width = {width}
height = {height}
fillet_r = {fillet_radius}

result = (cq.Workplane("XY")
    .box(length, width, height)
    .edges("|Z")
    .fillet(fillet_r))

cq.exporters.export(result, "{output_dir}/{id}.step")
cq.exporters.export(result, "{output_dir}/{id}.stl")
""",
    "cylinder": """
import cadquery as cq

diameter = {diameter}
height = {height}
wall = {wall_thickness}

result = (cq.Workplane("XY")
    .cylinder(height, diameter/2)
    .shell(wall) if wall > 0 else cq.Workplane("XY").cylinder(height, diameter/2))

cq.exporters.export(result, "{output_dir}/{id}.step")
cq.exporters.export(result, "{output_dir}/{id}.stl")
""",
    "l-bracket": """
import cadquery as cq

w = {width}
h = {height}
t = {thickness}
hole_d = {hole_diameter}
hole_s = {hole_spacing}

result = (cq.Workplane("XY")
    .box(w, h, t)
    .faces(">Z").workplane()
    .cboreHole(hole_d, hole_d*2, hole_d/2, spacing=(hole_s, hole_s))
    .edges("|Z").fillet(t/2))

cq.exporters.export(result, "{output_dir}/{id}.step")
cq.exporters.export(result, "{output_dir}/{id}.stl")
""",
    "gear": """
import cadquery as cq
import math

module = {module}
teeth = {num_teeth}
face_w = {face_width}
bore = {bore_diameter}

pitch_r = (module * teeth) / 2
outer_r = pitch_r + module
inner_r = pitch_r - 1.25 * module

result = (cq.Workplane("XY")
    .cylinder(face_w, outer_r)
    .faces(">Z").workplane()
    .hole(bore))

cq.exporters.export(result, "{output_dir}/{id}.step")
cq.exporters.export(result, "{output_dir}/{id}.stl")
""",
    "shaft": """
import cadquery as cq

d = {diameter}
l = {length}
kw = {keyway_width}
kd = {keyway_depth}

result = (cq.Workplane("XY")
    .cylinder(l, d/2)
    .faces(">Z").workplane()
    .rect(kw, d).cutBlind(-kd)
    .chamfer(0.5))

cq.exporters.export(result, "{output_dir}/{id}.step")
cq.exporters.export(result, "{output_dir}/{id}.stl")
""",
    "plate": """
import cadquery as cq

l = {length}
w = {width}
t = {thickness}
hd = {hole_diameter}
pattern = {hole_pattern}

pts = []
for i in range(pattern[0]):
    for j in range(pattern[1]):
        x = (i - (pattern[0]-1)/2) * (l / pattern[0])
        y = (j - (pattern[1]-1)/2) * (w / pattern[1])
        pts.append((x, y))

result = (cq.Workplane("XY")
    .box(l, w, t)
    .faces(">Z").workplane()
    .pushPoints(pts)
    .hole(hd))

cq.exporters.export(result, "{output_dir}/{id}.step")
cq.exporters.export(result, "{output_dir}/{id}.stl")
""",
    "sphere": """
import cadquery as cq

r = {radius}

result = cq.Workplane("XY").sphere(r)

cq.exporters.export(result, "{output_dir}/{id}.step")
cq.exporters.export(result, "{output_dir}/{id}.stl")
""",
}


def extract_params(prompt: str) -> dict:
    """Extract parameters from text prompt using keyword matching."""
    prompt_lower = prompt.lower()

    # Detect part type
    if any(w in prompt_lower for w in ["block", "box", "cube", "rectangular"]):
        part_type = "block"
    elif any(w in prompt_lower for w in ["cylinder", "tube", "pipe", "rod"]):
        part_type = "cylinder"
    elif any(w in prompt_lower for w in ["bracket", "l-shape", "angle"]):
        part_type = "l-bracket"
    elif any(w in prompt_lower for w in ["gear", "cog", "spur"]):
        part_type = "gear"
    elif any(w in prompt_lower for w in ["shaft", "axle", "spindle"]):
        part_type = "shaft"
    elif any(w in prompt_lower for w in ["plate", "panel", "flat"]):
        part_type = "plate"
    elif any(w in prompt_lower for w in ["sphere", "ball"]):
        part_type = "sphere"
    else:
        part_type = "block"  # Default

    # Extract dimensions (look for numbers with mm)
    import re
    dims = re.findall(r'(\d+\.?\d*)\s*mm', prompt_lower)
    nums = [float(d) for d in dims] if dims else []

    # Also look for bare numbers
    if not nums:
        nums = [float(n) for n in re.findall(r'\b(\d+\.?\d*)\b', prompt_lower)]

    # Default dimensions
    defaults = {
        "block": {"length": 50.0, "width": 30.0, "height": 10.0, "fillet_radius": 2.0},
        "cylinder": {"diameter": 20.0, "height": 40.0, "wall_thickness": 0.0},
        "l-bracket": {"width": 50.0, "height": 50.0, "thickness": 5.0, "hole_diameter": 6.0, "hole_spacing": 25.0},
        "gear": {"module": 2.0, "num_teeth": 20, "face_width": 10.0, "bore_diameter": 8.0},
        "shaft": {"diameter": 15.0, "length": 60.0, "keyway_width": 5.0, "keyway_depth": 3.0},
        "plate": {"length": 100.0, "width": 60.0, "thickness": 5.0, "hole_diameter": 6.0, "hole_pattern": [3, 2]},
        "sphere": {"radius": 25.0},
    }

    params = dict(defaults.get(part_type, defaults["block"]))

    # Override with extracted numbers
    if len(nums) >= 1:
        param_keys = list(params.keys())
        for i, key in enumerate(param_keys[:len(nums)]):
            params[key] = nums[i]

    features = []
    if "fillet" in prompt_lower or "rounded" in prompt_lower:
        features.append("fillet")
    if "hole" in prompt_lower:
        features.append("hole")
    if "chamfer" in prompt_lower:
        features.append("chamfer")
    if "keyway" in prompt_lower:
        features.append("keyway")

    return {
        "part_type": part_type,
        "dimensions": params,
        "features": features,
        "confidence": 0.85 if nums else 0.5,
    }


def generate_cad(part_type: str, params: dict, model_id: str) -> str:
    """Generate CadQuery code and execute it."""
    template = CAD_TEMPLATES.get(part_type, CAD_TEMPLATES["block"])

    code = template.format(
        output_dir=OUTPUT_DIR,
        id=model_id,
        **params
    )

    # Write and execute
    script_path = os.path.join(OUTPUT_DIR, f"{model_id}.py")
    with open(script_path, "w") as f:
        f.write(code)

    try:
        result = subprocess.run(
            ["python3", script_path],
            capture_output=True,
            text=True,
            timeout=30,
            cwd=OUTPUT_DIR
        )
        if result.returncode != 0:
            print(f"CadQuery error: {result.stderr}")
    except Exception as e:
        print(f"Execution error: {e}")

    return code


# --- API Endpoints ---
@app.post("/api/text-to-cad", response_model=CADResponse)
async def text_to_cad(request: CADRequest):
    """Generate a CAD model from text description."""
    model_id = str(uuid.uuid4())[:8]

    # Extract parameters
    extracted = extract_params(request.prompt)

    # Override part type if specified
    if request.part_type:
        extracted["part_type"] = request.part_type

    # Generate CAD
    code = generate_cad(extracted["part_type"], extracted["dimensions"], model_id)

    return CADResponse(
        id=model_id,
        part_type=extracted["part_type"],
        dimensions=extracted["dimensions"],
        features=extracted["features"],
        confidence=extracted["confidence"],
        code=code,
        step_url=f"/api/download/{model_id}.step",
        stl_url=f"/api/download/{model_id}.stl",
    )


@app.post("/api/analyze-image")
async def analyze_image(file: UploadFile = File(...)):
    """Analyze an image to extract CAD parameters."""
    # Save uploaded file
    file_id = str(uuid.uuid4())[:8]
    file_path = os.path.join(UPLOAD_DIR, f"{file_id}_{file.filename}")
    with open(file_path, "wb") as f:
        content = await file.read()
        f.write(content)

    # TODO: Send to GPT-4o Vision for analysis
    # For now, return a default response
    return {
        "file_id": file_id,
        "extracted": {
            "part_type": "block",
            "dimensions": {"length": 50, "width": 30, "height": 10},
            "features": ["fillet"],
            "material_hints": "metal",
            "confidence": 0.7,
        },
        "message": "Image received. GPT-4o Vision analysis requires OPENAI_API_KEY.",
    }


@app.post("/api/image-to-cad", response_model=CADResponse)
async def image_to_cad(file: UploadFile = File(...)):
    """Full pipeline: image → parameters → CAD model."""
    # Analyze image
    analysis = await analyze_image(file)
    extracted = analysis["extracted"]

    model_id = str(uuid.uuid4())[:8]
    code = generate_cad(extracted["part_type"], extracted["dimensions"], model_id)

    return CADResponse(
        id=model_id,
        part_type=extracted["part_type"],
        dimensions=extracted["dimensions"],
        features=extracted["features"],
        confidence=extracted["confidence"],
        code=code,
        step_url=f"/api/download/{model_id}.step",
        stl_url=f"/api/download/{model_id}.stl",
    )


@app.get("/api/download/{filename}")
async def download_file(filename: str):
    """Download a generated STEP or STL file."""
    file_path = os.path.join(OUTPUT_DIR, filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="File not found")

    media_type = "application/octet-stream"
    if filename.endswith(".step"):
        media_type = "application/step"
    elif filename.endswith(".stl"):
        media_type = "application/stl"

    return FileResponse(file_path, media_type=media_type, filename=filename)


@app.get("/api/health")
async def health():
    return {"status": "ok", "version": "1.0.0", "engine": "CadQuery 2.4.0"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
