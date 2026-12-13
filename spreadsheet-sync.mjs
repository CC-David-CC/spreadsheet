/** Observe the most recent device save. Account sync is handled by the mirror. */
export function createSpreadsheetSync({show, valid, events=globalThis, offline=()=>globalThis.navigator?.onLine===false}) {
  let receipt=null, checkId=0, closed=false;
  const pending='Account sync pending.';
  const unknown='Account sync unconfirmed. Check Files.';

  function clear() {
    if(!receipt)return;
    receipt=null;
    events.removeEventListener?.('online',connection);
    events.removeEventListener?.('offline',connection);
  }

  function track(context,path,result,message,current) {
    clear();
    // The temporary store also uses "synced" for successful in-memory writes.
    if(closed||context.storage==='temporary'||result.status==='conflict'||!context.valid()||!current())return;
    if(!result.version||result.path!==path){
      show(message+' '+unknown);
      return;
    }
    receipt={context,path,version:result.version,message,current};
    events.addEventListener?.('online',connection);
    events.addEventListener?.('offline',connection);
    show(message+' '+label(result,receipt.version));
  }

  function label(file,version) {
    if(file.status==='conflict')return 'This copy conflicts with another version. Resolve it in Files.';
    if(file.version!==version)return 'This copy changed. Check Files.';
    if(file.status==='synced')return 'Synced to your account.';
    if(file.status==='pending')return offline()?'Offline. '+pending:pending;
    return unknown;
  }

  // Workbook checks share one stat with the editor's persistent warning.
  // Exports have their own paths and versions, even in an unsaved workbook.
  async function check(context,workbook,snapshot) {
    const item=receipt, id=++checkId;
    if(!item)return;
    const active=()=>item===receipt&&id===checkId&&valid()&&item.context.valid()&&item.current();
    if(!active())return;
    const files=item.context.files;
    let note;
    try {
      const file=await (snapshot&&context.files===files&&item.path===workbook?snapshot:files.stat(item.path));
      if(!active())return;
      note=file.path!==undefined&&file.path!==item.path?unknown:label(file,item.version);
      if(note===pending&&typeof files.status==='function'){
        // A mirror error can concern a different file. Do not attribute it to this write.
        try {
          if((await files.status())?.error)note='Sync pending. Account sync reported an error. Check Files.';
        }catch{
          // This version is still pending even if account-wide status is unavailable.
        }
      }
    }catch{note=unknown;}
    if(active())show(item.message+' '+note);
  }

  function connection(){void check();}
  return {track,check,clear,dispose(){closed=true;clear();}};
}
