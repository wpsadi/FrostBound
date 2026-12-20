import json,sys,os
d=json.load(open(sys.argv[1]))
out=sys.argv[2]
os.makedirs(out,exist_ok=True)
def txt(n):
    t=n.get('type')
    c=n.get('content',[])
    if t=='text': return n.get('text','')
    if t=='heading': return '\n'+'#'*n['attrs'].get('level',2)+' '+''.join(txt(x) for x in c)+'\n'
    if t=='paragraph': return ''.join(txt(x) for x in c)+'\n'
    if t in('bulletList','orderedList','taskList'): return ''.join('- '+txt(x).strip().replace('\n','\n  ')+'\n' for x in c)
    if t=='table':
        rows=[]
        for r in c:
            rows.append('| '+' | '.join(txt(cell).strip().replace('\n',' ') for cell in r.get('content',[]))+' |')
        return '\n'.join(rows)+'\n'
    return ''.join(txt(x) for x in c)
idx=[]
byid={x['id']:x for x in d}
for x in d:
    body=''
    try:
        body=txt(json.loads(x['content'])) if x.get('content') else ''
    except Exception as e: body=str(x.get('content'))[:2000]
    par=byid.get(x.get('parentId'),{}).get('title','')
    idx.append((x['kind'],x['trashed'],len(body),x['title'],par))
    fn=f"{out}/{''.join(ch if ch.isalnum() else '_' for ch in x['title'])[:60]}_{x['id'][:6]}.md"
    open(fn,'w').write(f"# {x['title']}\nkind={x['kind']} trashed={x['trashed']} parent={par}\nprops={x.get('properties')}\n\n{body}")
for i in sorted(idx,key=lambda z:z[3]): print(i)
