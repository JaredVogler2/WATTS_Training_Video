"""Reader for the offline sample stream. Matrices are column major."""
import struct

def stream(path):
    with open(path, 'rb') as f:
        def floats(n): return struct.unpack('<%df'%n,f.read(n*4))
        while (tag:=f.read(4)):
            kind=int(struct.unpack('<f',tag)[0])
            if kind==1:
                i,w,h=map(int,floats(3))
                yield kind,(i,w,h,f.read(4*w*h))
            elif kind==2:
                i,n,stride,count,tex,blend=map(int,floats(6))
                yield kind,(i,n,stride,count,tex,blend,*floats(4),f.read(4*stride*n),f.read(4*count))
            elif kind==3:
                yield kind,(f.read(64),f.read(64))
            elif kind==4:
                i=int(floats(1)[0])
                mat=f.read(64)
                color=floats(4)
                yield kind,(i,mat,color,f.read(64*int(floats(1)[0])))
            elif kind==5: yield kind,()
            else: raise ValueError(kind)
