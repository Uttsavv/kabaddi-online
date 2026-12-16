// The same material runs in match play and in the UV bake for the Blender studies.
// Pattern coordinates are measured before skinning, so seams bend with the mesh.
export const kitFabric = `
uniform sampler2D uPrint, uDye, uPortrait;
uniform vec2 uTile;
uniform vec3 uJersey, uShorts, uSkin;
varying vec4 vPattern;

float band(float d, float r, float aa) {
  return 1.-smoothstep(r-aa,r+aa,abs(d));
}

vec3 kitColor(vec2 uv, vec3 home, out float relief, out float cloth) {
  float x=vPattern.x, y=vPattern.y, z=vPattern.z;
  float a=abs(x), edge=vPattern.w;
  float pixel=max(.0001,max(length(dFdx(vPattern.xyz)),length(dFdy(vPattern.xyz))));
  float aa=min(.006,pixel*.63);
  float closeUp=1.-smoothstep(.0011,.005,pixel);
  vec3 skin=home*uSkin;
  relief=0.;
  cloth=0.;
  if (y>1.535 && uv.x<.5 && uv.y<.5) {
    vec2 faceUV=(uTile+clamp(uv*2.,vec2(.007,.018),vec2(.993)))*.25;
    vec3 head=texture2D(uPortrait,faceUV).rgb;
    skin=mix(skin,head*mix(vec3(1.),uSkin,smoothstep(.02,.13,head.r-head.b)),smoothstep(1.535,1.568,y));
  }

  vec3 bone=vec3(.92,.88,.79);
  vec3 ink=vec3(.012,.018,.038);
  float sock=1.-smoothstep(.244-aa,.244+aa,y);
  float wrap=band(x>.0?a-.709:a-.726,x>.0?.034:.015,aa);
  float sleeve=smoothstep(.663-aa,.663+aa,y);
  float coverage=smoothstep(-aa,aa,edge);
  float shadow=exp(-abs(edge)*238.);
  if (y<.68) {
    vec3 cotton=mix(bone,ink,band(y-.218,.005,aa)+band(y-.232,.002,aa));
    cotton*=.94+.052*cos(1780.*(a+z))*closeUp;
    skin*=1.-.25*exp(-abs(y-.244)*230.)-.25*exp(-abs(y-.663)*230.);
    skin=mix(skin,cotton,sock);
  }
  if (a>.61) {
    vec3 tape=mix(bone,ink,band(a-.728,.003,aa));
    float rib=cos(873.*a+77.*z);
    return mix(skin,tape*(.93+.06*rib),wrap);
  }
  if (edge<-.03 && y>1.12) return skin;
  vec2 folds=texture2D(uDye,uv).rg;
  vec3 primary=uJersey;
  vec3 secondary=uShorts;
  float waist=y-1.028;
  float top=smoothstep(-aa,aa,waist);
  float grain=sin(2250.*(x+.55*z)+1200.*y)*cos(1990.*y-460.*z);
  float knit=1.-smoothstep(.00032,.00085,pixel);
  float seam=a-.101-.47*(1.51-y);
  float raglan=smoothstep(1.322,1.39,y);
  float panel=smoothstep(-aa,aa,seam)*raglan;
  // Tonal knitted shoulders and flatlock topstitching.
  float jacquard=cos(167.*(a+z*.25))*cos(168.*y);
  primary*=1.-.19*panel+.064*panel*jacquard*closeUp;
  // A knitted tonal chevron breaks up the larger front panels.
  float tier=y-.32*a;
  float meshZone=smoothstep(1.08,1.25,tier)*(1.-smoothstep(1.28,1.44,tier));
  float meshRows=cos(242.*tier)*cos(165.*x);
  primary*=1.-meshZone*(1.-panel)*(.075+.05*meshRows*closeUp);
  float piping=band(seam,.0019,aa)*raglan;
  float stitches=band(seam-.004,.00065,aa)*raglan*closeUp*(.65+.35*sin(1640.*y));
  primary=mix(primary,secondary,piping);
  primary=mix(primary,bone,.52*stitches);
  float binding=1.-smoothstep(.016-aa,.016+aa,edge);
  float stripe=band(edge-.0055,.0013,aa);
  float seamLine=band(edge-.0185,.00068,aa);
  primary=mix(primary,secondary,binding);
  primary=mix(primary,mix(bone,uJersey,smoothstep(.46,.66,uShorts.b)),stripe*.91);
  // Short twin flashes finish on the sleeve itself.
  float flash=a+.14*z-.245;
  float mark=(band(flash,.005,aa)+band(flash-.016,.003,aa))*smoothstep(1.44,1.50,y);
  primary=mix(primary,secondary,mark);
  // A straight woven strip ends at the leg binding. Keep it away from
  // the jersey so the player's silhouette stays legible in a low stance.
  float outer=smoothstep(.12,.15,a);
  float vent=outer*band(z+.004,.016,aa);
  secondary=mix(secondary,uJersey,vent);
  secondary=mix(secondary,ink,outer*band(z+.004,.003,aa));
  secondary=mix(secondary,uJersey,band(edge-.010,.002,aa));
  secondary*=1.-.13*binding;
  // Folded jersey hem over a ribbed elastic. Twin team-colour welts and
  // a narrow contrasting yarn run continuously around the waist.
  float elastic=band(waist+.021,.021,aa);
  float ribs=cos(1460.*(x+z))*.075*closeUp;
  float welt=band(waist+.029,.003,aa)+band(waist+.020,.0016,aa);
  float yarn=band(waist+.035,.00095,aa)*closeUp;
  float tab=a-.132+.62*(waist+.015);
  float ticks=(band(tab,.003,aa)+band(tab-.011,.003,aa))*band(waist+.013,.005,aa);
  vec3 belt=mix(ink,uJersey,welt);
  belt=mix(belt,bone,min(1.,yarn+ticks));
  secondary=mix(secondary,belt*(1.+ribs),elastic);
  float stitch=band(waist-.008,.0008,aa)*closeUp;
  primary*=1.-.19*stitch*(.68+.32*cos(1470.*(x+z)));
  relief+=.00055*welt-.00036*stitch;
  // The back uses the full canvas. The front uses just the digits.
  vec2 bib=z<0. ? vec2(.5-x/.245,(y-1.154)/.268) : vec2(.5+x/.152,(y-1.208)/.154);
  float text=texture2D(uPrint,clamp(bib,.0,1.)).a;
  text*=step(abs(bib.x-.5),.5)*step(0.,bib.y)*step(bib.y,z<0.?1.:.72);
  text*=step(.022,abs(z));
  primary=mix(primary,z<0.?bone:uShorts,text);
  vec2 leg=vec2(.5+(x+.095)/.101,(y-.755)/.112);
  float digits=texture2D(uPrint,clamp(leg,.0,1.)).a;
  digits*=step(abs(leg.x-.5),.5)*step(0.,leg.y)*step(leg.y,.72)*step(.03,z);
  secondary=mix(secondary,mix(bone,ink,smoothstep(.46,.66,uShorts.b)),digits);
  // Bound shield above the heart and opposing bars on the other side.
  if (z>.04 && ((y>1.322 && y<1.43) || (y>.755 && y<.844))) {
    float u=abs(x-(y>1.?.085:.095));
    float v=y-(y>1.?1.37:.801);
    float shield=max(max(u-.022,v-.025),-.028+.55*u-v);
    float badge=1.-smoothstep(-aa,aa,shield);
    float border=1.-smoothstep(-aa,aa,shield+.003);
    float chevron=v-.51*u;
    float chevs=(band(chevron+.012,.0028,aa)+band(chevron-.002,.0028,aa))*band(u,.014,aa);
    vec3 crest=mix(bone,mix(ink,uJersey,chevs),border);
    primary=mix(primary,crest,badge);
    secondary=mix(secondary,crest,badge);
    float slash=x+.088-.55*(y-1.37);
    float bars=(band(slash,.004,aa)+band(slash-.013,.004,aa))*band(y-1.37,.009,aa);
    primary=mix(primary,secondary,bars);
    relief+=.0009*badge;
  }
  vec3 color=mix(secondary,primary,top);
  float hemShade=exp(-abs(edge-.016)*550.);
  float waistShade=exp(-abs(waist+.003)*155.)+.62*exp(-abs(waist+.043)*290.);
  color*=folds.r*(1.-.21*hemShade-.22*seamLine-.40*waistShade);
  color*=1.+.044*grain*knit+.026*binding*cos(1900.*edge)*closeUp;
  relief+=(folds.g-.5)*.012+.00048*piping-.00048*hemShade;
  relief+=.000032*grain*knit-.0011*waistShade;
  // Compression liner is visible only below the shorts. The turned cloth
  // casts a contact shadow onto the neck, arm and lower layer.
  vec3 under=mix(skin,ink*.68,(1.-top)*sleeve);
  cloth=coverage*sleeve;
  relief*=cloth;
  return mix(under*(1.-.49*shadow),color,cloth);
}
`;

export function tailoredKit(shader) {
  shader.vertexShader = 'attribute vec4 _pattern; varying vec4 vPattern;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vPattern = _pattern;');
  shader.fragmentShader = kitFabric + 'uniform float uFlash, uGlow;\n' + shader.fragmentShader
    .replace('#include <map_fragment>', `#include <map_fragment>
      float height, cloth;
      diffuseColor.rgb=kitColor(vMapUv,diffuseColor.rgb,height,cloth);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // Screen derivatives of the relief in metres, in the deformed tangent plane.
      vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
      vec3 rx=cross(dy,normal), ry=cross(normal,dx);
      float det=dot(dx,rx);
      vec3 slope=(dFdx(height)*rx+dFdy(height)*ry)*sign(det)/max(1.e-10,abs(det));
      normal=normalize(normal-slope*min(1.,.55/max(.001,length(slope))));`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += uGlow*cloth*diffuseColor.rgb+vec3(1.,.25,.25)*uFlash;`);
}
