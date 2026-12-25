"""Stage, measure and publish one immutable ZIP. No CAD connection."""
import csv
import hashlib
import json
import math
import os
from pathlib import Path
import re
import sys
import tempfile
import zipfile

sys.path.insert(0,str(Path(__file__).resolve().parent))
import ezdxf
from geometry94 import measure_assembly, measure_part, read_step
from verify06 import mesh, near, require, sha


def layer(side,depth):
    if side=='through':
        return 'THROUGH'
    require(side in ('min','max'),'DXF side')
    return ('BLIND_Z' if side=='min' else 'BLIND_TOP_Z')+format(depth,'.9g')


def drawing(path,box,bores,create=False):
    a,b,_,c,d,_ = box
    points = [(a,b),(c,b),(c,d),(a,d)]
    circles = sorted((layer(side,h),x,y,diam/2) for x,y,diam,side,h in bores)
    if create:
        doc = ezdxf.new('R2010',units=ezdxf.units.MM)
        doc.layers.add('OUTLINE')
        space = doc.modelspace()
        space.add_lwpolyline(points,close=True,dxfattribs={'layer':'OUTLINE'})
        for name,x,y,r in circles:
            if name not in doc.layers:
                doc.layers.add(name,color=3)
            space.add_circle((x,y),r,dxfattribs={'layer':name})
        with path.open('x',encoding='utf8') as stream:
            doc.write(stream)
    doc = ezdxf.readfile(path)
    audit = doc.audit()
    require(doc.units==ezdxf.units.MM and not audit.has_errors and not audit.fixes,'DXF units or syntax')
    space = doc.modelspace()
    outlines = list(space.query('LWPOLYLINE'))
    require(len(outlines)==1 and len(space)==1+len(circles),'DXF entity count')
    line = outlines[0]
    require(line.closed and len(line)==4 and not line.has_arc and not line.has_width and
            line.dxf.layer=='OUTLINE' and abs(line.dxf.elevation)<1e-8 and
            all(near(p,q,.001) for p,q in zip(line.get_points('xy'),points)), 'DXF outline')
    for e in space:
        require(e.dxftype() in ('CIRCLE','LWPOLYLINE') and near(e.dxf.extrusion,[0,0,1],1e-8)
                and abs(e.dxf.thickness)<1e-8,'DXF plane')
    actual = sorted((e.dxf.layer,e.dxf.center.x,e.dxf.center.y,e.dxf.radius,e.dxf.center.z)
                    for e in space.query('CIRCLE'))
    require(len(actual)==len(circles) and all(p[0]==q[0] and near(p[1:],(*q[1:],0),.001)
            for p,q in zip(actual,circles)), 'DXF circles, side or depth')
    return dict(sha256=sha(path),circles=len(actual),layers=sorted({e.dxf.layer for e in space}))


def table(path,rows):
    data = [[str(v) for v in row] for row in rows]
    require(data and data[0] and all(len(row)==len(data[0]) for row in data),'CSV columns')
    with path.open('x',encoding='utf-8-sig',newline='') as stream:
        csv.writer(stream,delimiter=';').writerows(data)
    with path.open(encoding='utf-8-sig',newline='') as stream:
        require(list(csv.reader(stream,delimiter=';'))==data,'CSV readback')


def refine(step,out,measured,angles):
    attempts = measured['meshes'] = []
    for angle in angles:
        require(math.isfinite(angle) and 0 < angle <= math.pi,'mesh angle')
        # A fresh import prevents reuse of an earlier triangulation by the kernel.
        solid, = read_step(step,1)
        with tempfile.TemporaryDirectory(dir=out.parent) as tmp:
            candidate = Path(tmp)/'candidate.stl'
            require(solid.exportStl(str(candidate),tolerance=.005,angularTolerance=angle,
                                    parallel=False,relative=False),'mesh export')
            info = mesh(candidate,measured['bounds_mm'],measured['volume_mm3'])
            attempts.append(dict(angle_rad=angle,**info))
            if info['accepted']:
                candidate.rename(out)
                return
    raise ValueError('no accepted STL')


def checked_names(names):
    require(names and len(names)==len({n.casefold() for n in names}), 'empty or duplicate delivery')
    for name in names:
        require(re.fullmatch(r'[A-Za-z0-9_-]+\.(?:a3d|m3d|step|stl|dxf|csv)',name) and
                not re.match(r'(?i)^(con|prn|aux|nul|com[0-9]|lpt[0-9])\.',name),'unsafe filename')
    return set(names)


def verify_archive(path, hashes):
    expected = checked_names(list(hashes))
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        require(len(names)==len(expected) and set(names)==expected,'ZIP completeness')
        require(archive.testzip() is None,'ZIP CRC')
        for name in names:
            require(hashlib.sha256(archive.read(name)).hexdigest()==hashes[name],'ZIP hash '+name)
    return dict(files=len(expected),sha256=sha(Path(path)))


def stage(plan,work,report):
    expected = checked_names(plan['required'])
    files = work/'files'
    files.mkdir()
    def target(name,ext):
        require(name in expected and name.endswith('.'+ext),'undeclared file '+name)
        p = files/name
        require(not p.exists(),'repeated file '+name)
        return p

    def snapshot(src,dst,digest):
        data = Path(src).read_bytes()
        require(data and hashlib.sha256(data).hexdigest()==digest,'source hash '+dst.name)
        with dst.open('xb') as stream:
            stream.write(data)

    parts = {}
    require(plan['parts'],'empty part list')
    for name,spec in plan['parts'].items():
        report['stage'] = 'part '+name
        folder = Path(spec['folder'])
        rec = json.loads((folder/'native.json').read_text('utf8'))
        require(rec['stage']=='awaiting_independent_check','native stage')
        for ext in ('m3d','step'):
            record = rec['files'][ext]
            dst = target(name+'.'+ext,ext)
            snapshot(folder/('part.'+ext),dst,record['sha256'])
            require(dst.stat().st_size==record['size'],'native file size')
        step = files/(name+'.step')
        solid,m = measure_part(step,spec['expected'])
        parts[name] = solid
        report['parts'][name] = m
        native = rec['reopened']
        require(near(m['bounds_mm'],native['bounds']) and
                abs(m['volume_mm3']-native['volume'])<=m['volume_mm3']*.0001,'native geometry')
        if 'angles' in spec:
            refine(step,target(name+'.stl','stl'),m,spec['angles'])
        if spec.get('dxf'):
            require('bores' in m,'DXF requires checked panel')
            m['dxf'] = drawing(target(name+'.dxf','dxf'),m['bounds_mm'],m['bores'],True)
    for name,spec in plan.get('assemblies',{}).items():
        report['stage'] = 'assembly '+name
        step = target(name,'step')
        snapshot(spec['file'],step,spec['sha256'])
        _,m = measure_assembly(step,parts,spec['instances'])
        report['assemblies'][name] = m
        require(not m['hits'],'assembly collision')
    for name,spec in plan.get('native',{}).items():
        report['stage'] = 'native '+name
        require(report['assemblies'] and sorted(spec['parts'])==sorted(parts) and
                all({i['part'] for i in model['instances']}==set(parts)
                    for model in plan['assemblies'].values()),'A3D component list')
        snapshot(spec['file'],target(name,'a3d'),spec['sha256'])
    for name,rows in plan.get('tables',{}).items():
        report['stage'] = 'table '+name
        table(target(name,'csv'),rows)
    report['stage'] = 'completeness'
    require({p.name for p in files.iterdir()}==expected,'delivery completeness')
    hashes = {name:sha(files/name) for name in sorted(expected)}
    report['files'] = hashes
    path = work/'bundle.zip'
    with zipfile.ZipFile(path,'x',zipfile.ZIP_DEFLATED) as archive:
        for name in hashes:
            archive.write(files/name,name)
    report['zip'] = verify_archive(path,hashes)
    return path


def export_checked(plan,output):
    output = Path(output).absolute()
    require(output.suffix.lower()=='.zip' and output.parent.is_dir(),'output ZIP path')
    diagnostics = output.parent/'.diagnostics'
    diagnostics.mkdir(exist_ok=True)
    report = dict(version='0.94.0',stage='start',accepted=False,parts={},assemblies={})
    with tempfile.NamedTemporaryFile(mode='w',encoding='utf8',dir=diagnostics,delete=False,
                                     prefix=output.stem+'-',suffix='.json') as log:
        try:
            if output.exists():
                raise FileExistsError(output.name)
            with tempfile.TemporaryDirectory(dir=output.parent,prefix='.stage-') as tmp:
                archive = stage(plan,Path(tmp),report)
                report['stage'] = 'publish'
                # Same filesystem. Windows rename fails if the destination appeared meanwhile.
                if os.name=='nt':
                    os.rename(archive,output)
                else:
                    os.link(archive,output)
                report.update(accepted=True,stage='complete')
        except Exception as error:
            report['error'] = str(error)
            error.add_note('Diagnostics '+log.name)
            raise
        finally:
            json.dump(report,log,ensure_ascii=False,indent=2,allow_nan=False)
    return report


if __name__=='__main__':
    args = json.load(sys.stdin)
    if args['action']=='measure':
        _,result = measure_part(args['step'],args['expected'])
    elif args['action']=='assembly':
        parts = {name:measure_part(spec['step'],spec['expected'])[0]
                 for name,spec in args['parts'].items()}
        _,result = measure_assembly(args['step'],parts,args['instances'])
    elif args['action']=='export':
        result = export_checked(args['plan'],args['output'])
    elif args['action']=='verify':
        result = verify_archive(args['archive'],args['hashes'])
    else:
        raise ValueError('unknown action')
    print(json.dumps(result,allow_nan=False))
