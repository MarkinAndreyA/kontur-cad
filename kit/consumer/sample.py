"""Synthetic through-bore fixture. XY in millimetres, material along +Z."""
import sys
import cadquery as cq

plate = cq.Solid.makeBox(80, 40, 10)
for x in (16, 64):
    plate = plate.cut(cq.Solid.makeCylinder(4, 12, cq.Vector(x, 20, -1)))
cq.exporters.export(plate, sys.argv[1])
