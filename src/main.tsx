import { StrictMode, useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Bookmark, Check, CircleHelp, CloudUpload, Layers, LoaderCircle, LockKeyhole, PencilLine, ScanLine, Search, Settings2, Trash2, Upload, X } from 'lucide-react'
import { byId, entryKey, example, format, leagues, normalize, rankIVs, type Entry, type League, type MaxLevel } from './rank'
import { Insight, LeagueCard, Profile } from './Results'
import { Portrait } from './Artwork'
import { Details, Dialog, Editor, Help, Settings } from './Dialogs'
import { analyzeFile } from './ocr'
import './style.css'

type View = 'checker' | 'collection'
type Modal = 'settings'|'help'|'edit'|'manual'|'review'|'failure'|League|null
type Toast = {message: string; undo?:()=>void}

function load<T,>(key:string,fallback:T):T {
  try {return JSON.parse(localStorage.getItem(key)??'null') ?? fallback}
  catch {return fallback}
}

function Collection({items,max,open,remove,add}:{
  items:Entry[];max:MaxLevel;open:(e:Entry)=>void;remove:(e:Entry)=>void;add:()=>void
}) {
  const [query,setQuery]=useState('')
  const [sort,setSort]=useState('recent')
  const ranked = useMemo(()=>items.map(entry=>({
    entry, pokemon:byId.get(entry.id)!, ranks:leagues.map(cap=>rankIVs(entry,cap,max))
  })),[items,max])
  const visible=ranked.filter(({pokemon})=>normalize(pokemon.name).includes(normalize(query))||String(pokemon.dex).padStart(4,'0').includes(query.replace('#','')))
  if (sort==='name') visible.sort((a,b)=>a.pokemon.name.localeCompare(b.pokemon.name))
  if (sort==='great'||sort==='ultra'){
    const i = sort==='great'?0:1
    visible.sort((a,b)=> Number(a.ranks[i].overCap)-Number(b.ranks[i].overCap) || a.ranks[i].rank-b.ranks[i].rank)
  }
  if (!items.length) return <section className="empty card">
    <Bookmark size={36}/><h2>No saved Pokémon yet</h2>
    <p>Check a Pokémon, then save it here to compare its ranks.</p>
    <button className="button save" onClick={add}>Open IV Checker</button>
  </section>
  return <section className="card collection">
    <div className="filters">
      <div className="field"><Search size={17}/><input type="search" aria-label="Search collection" placeholder="Search Pokémon" value={query} onChange={e=>setQuery(e.target.value)}/></div>
      <select aria-label="Sort collection" value={sort} onChange={e=>setSort(e.target.value)}>
        <option value="recent">Recently saved</option><option value="name">Name A–Z</option>
        <option value="great">Great League rank</option><option value="ultra">Ultra League rank</option>
      </select>
    </div>
    {visible.map(({entry,pokemon,ranks})=><div className="item" key={entryKey(entry)}>
      <button className="item-content" onClick={()=>open(entry)}>
        <Portrait pokemon={pokemon}/><div><h3>{pokemon.name}</h3>
        <span>{entry.cp?'CP '+format(entry.cp)+' · ':''}{entry.ivs.join(' / ')}</span></div>
        {ranks.map(r=><div className="metric" key={r.cap}><span>{r.cap===1500?'Great':'Ultra'} League</span>
          <b>{r.overCap?'Over cap':'#'+format(r.rank)}</b></div>)}
      </button>
      <button className="round remove" aria-label={'Remove '+pokemon.name} onClick={()=>remove(entry)}><Trash2 size={17}/></button>
    </div>)}
    {!visible.length && <p className="nothing">No Pokémon match this search.</p>}
  </section>
}

function App() {
  const [page,setPage]=useState<View>('checker')
  const [entry,setEntry]=useState<Entry>(example)
  const [collection,setCollection]=useState<Entry[]>(()=>load<Entry[]>('rankdex.collection',[]).filter(p=>byId.has(p.id)))
  const [max,setMax]=useState(()=>load<MaxLevel>('rankdex.level',50))
  const [dialog,setDialog]=useState<Modal>(null)
  const [scanError,setScanError]=useState('')
  const [pending,setPending]=useState<Entry>()
  const [toast,notify]=useState<Toast>()
  const [scanning,setScanning]=useState(false)
  const [drag,setDrag]=useState(false)
  const upload=useRef<HTMLInputElement>(null)
  const results=useMemo(()=>leagues.map(cap=>rankIVs(entry,cap,max)),[entry,max])
  const saved=collection.some(p=>entryKey(p)===entryKey(entry))
  const close=()=>setDialog(null)
  const show=(item:Entry)=>{
    setEntry(item)
    setPage('checker')
    close()
    window.scrollTo({top:0})
  }
  function persist(key:string,value:unknown) {
    try {localStorage.setItem('rankdex.'+key,JSON.stringify(value))}
    catch {notify({message:'Browser storage is unavailable. Changes will last until you reload.'})}
  }
  function updateCollection(items:Entry[]) {
    setCollection(items)
    persist('collection',items)
  }
  function remove(item:Entry) {
    const key=entryKey(item)
    const filtered=collection.filter(p=>entryKey(p)!==key)
    notify({message:byId.get(item.id)!.name+' removed',undo:()=>updateCollection(collection)})
    updateCollection(filtered)
  }
  function save(){
    if (saved) {setPage('collection');return}
    notify({message:byId.get(entry.id)!.name+' saved to collection'})
    updateCollection([{id:entry.id,ivs:entry.ivs,cp:entry.cp},...collection])
  }
  async function processFile(file?:File) {
    if (!file || scanning) return
    close()
    notify(undefined)
    setScanning(true)
    try {
      const {review,...scanned} = await analyzeFile(file)
      if (review) {
        setPending(scanned)
        setDialog('review')
      } else {
        show(scanned)
        notify({message:'Appraisal scanned. Use the pencil to correct any values.'})
      }
    } catch (error) {
      setScanError(error instanceof Error?error.message:'Try a clearer screenshot.')
      setDialog('failure')
    } finally {setScanning(false)}
  }
  useEffect(()=>{
    if (toast) {
      const timer=window.setTimeout(()=>notify(undefined),5000)
      return ()=>clearTimeout(timer)
    }
  },[toast])
  useEffect(()=>{
    const paste=(e:ClipboardEvent)=>{
      const file=e.clipboardData?.files[0]
      if (file && file.type.startsWith('image/')) {e.preventDefault();void processFile(file)}
    }
    const over=(e:DragEvent)=>{e.preventDefault();if (e.dataTransfer?.types.includes('Files')) setDrag(true)}
    const leave=(e:DragEvent)=>{if (!e.relatedTarget) setDrag(false)}
    const drop=(e:DragEvent)=>{e.preventDefault();setDrag(false);void processFile(e.dataTransfer?.files[0])}
    window.addEventListener('paste',paste);window.addEventListener('drop',drop)
    window.addEventListener('dragover',over);window.addEventListener('dragleave',leave)
    return ()=>{
      window.removeEventListener('paste',paste);window.removeEventListener('drop',drop)
      window.removeEventListener('dragover',over);window.removeEventListener('dragleave',leave)
    }
  },[scanning])
  const checking=page==='checker'
  const chosen=results.find(r=>r.cap===dialog)

  return <>
    <header className="topbar">
      <div className="container top-inner">
        <button className="logo" onClick={()=>setPage('checker')}><img src="/rankdex.svg" alt=""/>Rank<span>Dex</span></button>
        <nav aria-label="Main">
          <button aria-current={checking?'page':undefined} onClick={()=>setPage('checker')}><ScanLine/>IV Checker</button>
          <button aria-current={!checking?'page':undefined} onClick={()=>setPage('collection')}><Layers/>Collection{collection.length>0 && <span className="count">{collection.length}</span>}</button>
        </nav>
        <div className="tools">
          <button className="how" aria-label="How it works" onClick={()=>setDialog('help')}><CircleHelp/><span>How it works</span></button>
          <button className="round" aria-label="Ranking settings" title="Ranking settings" onClick={()=>setDialog('settings')}><Settings2/></button>
        </div>
      </div>
    </header>
    <main className="container">
      <section className="intro">
        <div>
          <h1>{checking?'PvP IV Checker':'Collection'}</h1>
          <p>{checking?'Check how your Pokémon ranks in Great League and Ultra League.':
            collection.length+' saved Pokémon · Level '+max+' cap'}</p>
        </div>
        <div className="actions">
          <button className="button secondary" onClick={()=>setDialog('manual')}><PencilLine/>Manual entry</button>
          <button className="button primary" onClick={()=>upload.current?.click()}><Upload/>Upload screenshot</button>
        </div>
      </section>
      <input hidden type="file" aria-label="Appraisal screenshot" accept="image/*" ref={upload} onChange={e=>{void processFile(e.target.files?.[0]);e.target.value=''}}/>
      {checking ? <div className="dashboard">
        <Profile entry={entry} saved={saved} edit={()=>setDialog('edit')} save={save}/>
        <div className="leagues">
          {results.map(result=><LeagueCard key={result.cap} result={result} open={()=>setDialog(result.cap)}/>)}
          <Insight results={results} entry={entry}/>
        </div>
      </div> : <Collection items={collection} max={max} open={show} remove={remove} add={()=>setPage('checker')}/>}
      <footer><LockKeyhole size={14}/> Screenshots are processed locally on your device.</footer>
    </main>
    {dialog && <Dialog close={close} title={
      dialog==='help'?'How it works':dialog==='settings'?'Ranking settings':dialog==='manual'?'Manual entry':
      dialog==='review'?'Review appraisal':dialog==='failure'?'Unable to scan':dialog==='edit'?'Edit Pokémon':'Rank details'}>
      {dialog==='help' && <Help/>}
      {dialog==='settings' && <Settings max={max} update={n=>{setMax(n);persist('level',n)}}/>}
      {chosen && <Details entry={entry} r={chosen}/>}
      {(dialog==='edit'||dialog==='review'||dialog==='manual') && <Editor initial={dialog==='edit'?entry:dialog==='review'?pending:undefined} submit={show} review={dialog==='review'}/>}
      {dialog==='failure' && <><p>{scanError}</p>
        <div className="actions retry"><button className="button secondary" onClick={()=>setDialog('manual')}>Manual entry</button>
        <button className="button primary" onClick={()=>upload.current?.click()}>Try again</button></div></>}
    </Dialog>}
    {(drag || scanning) && <div className="overlay" role="status">
      <div className="card">{scanning?<><LoaderCircle className="spinner"/>Reading appraisal…</>:<><CloudUpload/>Drop your appraisal screenshot</>}</div>
    </div>}
    {toast && <div className="toast" role="status"><Check size={18}/>{toast.message}
      {toast.undo && <button onClick={()=>{toast.undo!();notify(undefined)}}>Undo</button>}
      <button aria-label="Dismiss" onClick={()=>notify(undefined)}><X size={16}/></button>
    </div>}
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App/></StrictMode>)
