from pathlib import Path
from PIL import Image, ImageDraw
import subprocess
root=Path(__file__).resolve().parent
folder=root/'build'/'AppIcon.iconset'
folder.mkdir(parents=True,exist_ok=True)
size=1024
im=Image.new('RGBA',(size,size),(0,0,0,0));d=ImageDraw.Draw(im)
d.rounded_rectangle((36,36,988,988),radius=210,fill='#142b43')
d.rounded_rectangle((170,180,854,844),radius=104,fill='#1b3c52')
for x,h,c in [(284,180,'#427a84'),(444,306,'#56a298'),(604,448,'#a6dfc0')]:
 d.rounded_rectangle((x,756-h,x+112,756),radius=23,fill=c)
d.line([(260,435),(420,345),(570,376),(752,233)],fill='#e7fff2',width=34,joint='curve')
d.line([(647,233),(752,233),(752,338)],fill='#e7fff2',width=34,joint='curve')
for n in [16,32,128,256,512]:
 for scale in [1,2]:
  suffix='@2x' if scale==2 else ''
  im.resize((n*scale,n*scale),Image.Resampling.LANCZOS).save(folder/f'icon_{n}x{n}{suffix}.png')
subprocess.run(['iconutil','-c','icns',str(folder),'-o',str(root/'build'/'AppIcon.icns')],check=True)
