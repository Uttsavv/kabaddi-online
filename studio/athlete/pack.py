import gzip,json,struct,numpy as np,sys
T={'Float32Array':np.float32,'Uint32Array':np.uint32,'Uint16Array':np.uint16,'Int16Array':np.int16,'Uint8Array':np.uint8}
def load(p):
  b=open(p,'rb').read()
  if b[:2]==b'\x1f\x8b': b=gzip.decompress(b)
  assert struct.unpack('<I',b[:4])[0]==827344973
  n=struct.unpack('<I',b[4:8])[0]; h=json.loads(b[8:8+n]); d=b[8+n:]
  A={a['name']:np.frombuffer(d,dtype=T[a['type']],count=a['length'],offset=a['offset']) for a in h['arrays']}
  return h['meta'],A
if __name__=='__main__':
  m,A=load(sys.argv[1]); s=json.dumps(m); print(s[:int(sys.argv[2]) if len(sys.argv)>2 else 3000]); print({k:(v.dtype.name,v.shape) for k,v in A.items()})
