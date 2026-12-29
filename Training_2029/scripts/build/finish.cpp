// Composite a tracked lighting and flush hardware pass over BT.709 4:2:0 plates.
// Film coordinates use a 900-line gate. No temporal state across cuts or restarts.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>
using namespace std;
constexpr int W=1600, H=900, N=W*H;
using Byte=unsigned char;
static Byte img[N*3/2], luma[N];
static int light[H/4][W/4], curve[256], blue[256], red[256];
struct Point { float x,y,r; };
float fall(float d) { return expf(-d*d); }

void expose(Point face, Point task) {
    float fx=clamp(face.r*1.85f,290.f,570.f);
    for(int j=0;j<H/4;j++) {
        float y=4*j+2;
        float top=fall((y-165)/520), fy=fall((y-face.y)/fx);
        float ty=fall((y-task.y)/270);
        for(int i=0;i<W/4;i++) {
            float x=4*i+2;
            float edge=powf((x-820)/990,2)+powf((y-445)/750,2);
            float key=fy*fall((x-face.x)/fx);
            float fill=ty*fall((x-task.x)/380);
            light[j][i]=lroundf(256*(.956f+.065f*top+.175f*key+.146f*fill-.128f*edge));
        }
    }
    for(int y=0;y<H;y++){
        const Byte* src=img+y*W;
        Byte* dst=luma+y*W;
        int* gain=light[y/4];
        for(int x=0;x<W;x++) {
            int v=src[x], a=curve[v];
            // Keep reflectors and white lettering below the video shoulder.
            dst[x]=clamp(a+((gain[x/4]-256)*min(a-16,2*(235-a))>>8),16,235);
        }
        if(y&1) continue;
        for(int x=0;x<W;x+=2) {
            int k=N+y*W/4+x/2;
            int v=src[x];
            img[k]=clamp(int(img[k])+blue[v],16,240);
            img[k+N/4]=clamp(int(img[k+N/4])+red[v],16,240);
        }
    }
}
// Projected tangent basis for each shallow countersink. Reject coloured or
// shadowed foreground with a soft matte derived from the white aircraft paint.
void head(float x,float y,float a,float b,float c,float d){
    float det=a*d-b*c, r=max(hypotf(a,b),hypotf(c,d));
    if(abs(det)<1 || r>20) return;
    int x0=max(0,int(x-1.45*r)), x1=min(W,int(x+1.45*r+1));
    for(int j=max(0,int(y-1.45*r));j<min(H,int(y+1.45*r+1));j++)
    for(int i=x0;i<x1;i++){
        float u=((i+.5f-x)*d-(j+.5f-y)*c)/det;
        float v=((j+.5f-y)*a-(i+.5f-x)*b)/det;
        float rho=sqrtf(u*u+v*v);
        if(rho>1.42f) continue;
        int k=j*W+i, uv=N+j/2*(W/2)+i/2;
        int chroma=abs(img[uv]-128)+abs(img[uv+N/4]-128);
        float m=clamp((img[k]-143)/32.f,0.f,1.f)*clamp((10-chroma)/6.f,0.f,1.f);
        float z=-26*fall((rho-1)/.19f)+(11*v-3*u)*fall((rho-.79f)/.2f)-4*fall(rho/.8f);
        luma[k]=clamp(int(luma[k])+int(roundf(m*z)),16,235);
    }
}
int main(int argc,char** argv){
    if(argc!=2) return 1;
    auto f=fopen(argv[1],"rb"); if(!f) return 2;
    for(int i=0;i<256;i++){
        float x=clamp((i-16)/219.f,0.f,1.f);
        curve[i]=round(19+212*x+8*sin((x-.49)*6.28318));
        blue[i]=round(3*fall((x-.22f)/.33f)-2*fall((x-.74f)/.22f));
        red[i]=round(-1*fall((x-.25f)/.34f)+2*fall((x-.72f)/.22f));
    }
    Point p[2]; int count;
    while(fread(p,sizeof(p),1,f)==1){
        if(fread(img,1,sizeof img,stdin)!=sizeof img || fread(&count,4,1,f)!=1) return 3;
        expose(p[0],p[1]);
        while(count-->0){
            float q[6]; if(fread(q,sizeof(q),1,f)!=1) return 4;
            head(q[0],q[1],q[2],q[3],q[4],q[5]);
        }
        if(fwrite(luma,N,1,stdout)!=1 || fwrite(img+N,N/2,1,stdout)!=1) return 5;
    }
    fclose(f);
}
