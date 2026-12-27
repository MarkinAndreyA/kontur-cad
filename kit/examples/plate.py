"""Two synthetic plates and a fixed inspection card. Units: mm."""
import json
import hashlib
import math
from pathlib import Path
import cadquery as cq

for name, x in [('A',64), ('B',65)]:
    part=cq.Solid.makeBox(80,40,10)
    for center in (16,x):
        part=part.cut(cq.Solid.makeCylinder(4,12,cq.Vector(center,20,-1)))
    cq.exporters.export(part,name+'.step')
    digest=hashlib.sha256(Path(name+'.step').read_bytes()).hexdigest()
    declaration=dict(material='demo',source='Synthetic exercise only',sha256=digest)
    Path(name+'.json').write_text(json.dumps(declaration,indent=2),encoding='utf8')
    if name=='A':
        part.exportStl('A.stl', tolerance=0.002, angularTolerance=0.02)

card=dict(name='Plate 80 x 40',units='mm',solids=1,dimensions=[80,40,10],
          material='demo',volume=32000-320*math.pi,
          holes=[[x,20,8,'through',10] for x in (16,64)],
          sections=[dict(z=5,rectangles=[[0,0,80,40]],circles=[[16,20,8],[64,20,8]])],
          tolerances=dict(dimensions=0.01,volume=0.01,bore_xy=0.01,bore_diameter=0.01,
                          bore_depth=0.01,section=0.01))
Path('plate.json').write_text(json.dumps(card,indent=2),encoding='utf8')

def block(name, x, width):
    part=cq.Solid.makeBox(width, 10, 5)
    cq.exporters.export(part,name+'.step')
    return dict(step=name+'.step',origin=[x,0,0],
                sha256=hashlib.sha256(Path(name+'.step').read_bytes()).hexdigest())

motion=dict(name='Travel',parts=dict(slider=block('slider',0,8),stop=block('stop',24,2)),
            pairs=[dict(ids=['slider','stop'],min_mm=0.1,allow_touch=False)],
            motion=dict(kind='translation',moving='slider',axis=[1,0,0],pivot=[0,0,0],
                        start=0,end=40,step=40,resolution=0.1))
Path('travel.json').write_text(json.dumps(motion,indent=2),encoding='utf8')
