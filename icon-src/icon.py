R=200;cx=cy=256;k=R*3**.5/2
a,b=.245,.755  # 端の ● の位置。どの面も同じにして、余白をそろえる
P={4:[(a,a),(b,a),(a,b),(b,b)],5:[(a,a),(b,a),(.5,.5),(a,b),(b,b)],6:[(a,a),(a,.5),(a,b),(b,a),(b,.5),(b,b)]}
F=[(6,(cx,cy-R),(k,R/2),(-k,R/2)),(4,(cx-k,cy-R/2),(k,R/2),(0,R)),(5,(cx,cy),(k,-R/2),(0,R))]
def svg(face,pip,bg=None,rad=.112,gap=.024):
    s='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
    if bg:s+=f'<rect width="512" height="512" fill="{bg}"/>'
    for n,o,u,v in F:
        s+=f'<g transform="matrix({u[0]:.3f} {u[1]:.3f} {v[0]:.3f} {v[1]:.3f} {o[0]:.3f} {o[1]:.3f})"><path d="M{gap} {gap}H{1-gap}V{1-gap}H{gap}z" fill="{face}"/>'
        s+=''.join(f'<circle cx="{x}" cy="{y}" r="{rad}" fill="{pip}"/>' for x,y in P[n])+'</g>'
    return s+'</svg>'
open('icon-dark.svg','w').write(svg('#fff','#161616','#161616'))
open('icon-light.svg','w').write(svg('#161616','#fff','#fff'))
open('icon-mark.svg','w').write(svg('#e8e8e8','#232323'))
open('icon-small.svg','w').write(svg('#fff','#161616','#161616',.115,.035))

# 小さい表示用：32 px 前後はさいころを枠いっぱいに、24 px 以下は 1 つの面（5 の目）だけにする
small=svg('#fff','#161616','#161616',.115,.035).replace('viewBox="0 0 512 512"','viewBox="46 46 420 420"')
open('icon-small.svg','w').write(small)
def flat(face,pip,bg):
    s=f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="{bg}"/><rect x="1" y="1" width="14" height="14" fill="{face}"/>'
    return s+''.join(f'<circle cx="{x}" cy="{y}" r="1.6" fill="{pip}"/>' for x,y in ((4.55,4.55),(11.45,4.55),(8,8),(4.55,11.45),(11.45,11.45)))+'</svg>'
open('icon-tiny.svg','w').write(flat('#fff','#161616','#161616'))
open('icon-mark.svg','w').write(flat('#e8e8e8','#161616','#0f0f10'))
