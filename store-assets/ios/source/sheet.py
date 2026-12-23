# Flattens to RGB (App Store rejects alpha), checks sizes, writes a preview sheet to argv[1]
import sys,glob
from PIL import Image
for d,s in(('iphone-6.9',(1320,2868)),('ipad-13',(2064,2752))):
    fs=sorted(glob.glob(f'../{d}/*.png'));assert len(fs)==5
    W=400;H=W*s[1]//s[0];sh=Image.new('RGB',(W*5,H))
    for i,f in enumerate(fs):
        im=Image.open(f).convert('RGB');assert im.size==s,(f,im.size);im.save(f,optimize=False);sh.paste(im.resize((W,H)),(W*i,0))
    sh.save(f'{sys.argv[1]}/{d}.png');print(d,'ok')
# Apple's 6.3-inch size has almost the same shape, so scale the 6.9-inch set down
import os
os.makedirs('../iphone-6.3',exist_ok=True)
for f in sorted(glob.glob('../iphone-6.9/*.png')):
    Image.open(f).resize((1206,2622),Image.LANCZOS).save(f.replace('iphone-6.9','iphone-6.3'))
for n,s,b in(('header',(3840,1646),(1097,493,2743,1154)),('search',(3840,2560),(836,765,3004,1795))):
    f=f'../header-and-search/product-page-{n}.png';im=Image.open(f).convert('RGB');assert im.size==s;im.save(f)
    im.crop(b).resize((800,800*(b[3]-b[1])//(b[2]-b[0]))).save(f'{sys.argv[1]}/{n}-safe.png');print(n,'ok')
# 6.5-inch slot: same width scale, trim a few pixels off the bottom
os.makedirs('../iphone-6.5',exist_ok=True)
for f in sorted(glob.glob('../iphone-6.9/*.png')):
    im=Image.open(f);h=round(im.height*1284/im.width);assert h>=2778
    im.resize((1284,h),Image.LANCZOS).crop((0,0,1284,2778)).save(f.replace('iphone-6.9','iphone-6.5'))
