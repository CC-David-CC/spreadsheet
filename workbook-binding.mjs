/** A path and a content hash alone cannot distinguish copies of the same template. */
export const changedWorkbook='The original spreadsheet changed or moved. Your edits are still open. Enter a new filename and choose Save to keep both copies.';

export function matchesWorkbook(context, binding, actual) {
 if(!binding?.version || !actual || actual.version!==binding.version)return false;
 if(context.storage!=='temporary')return true;
 return !!binding.acceptedRevision && binding.acceptedRevision===actual.acceptedRevision;
}

export function workbookContext(context,path,owner,receipt) {
 if(context.storage!=='temporary')return Object.freeze({version:1,storage:'mirror',path,owner});
 return Object.freeze({version:1,storage:'temporary',path,owner,
  sha256:receipt.sha256,acceptedRevision:receipt.acceptedRevision});
}

export function writeBound(context,path,data,binding,signal) {
 if(binding?.version===null)return context.files.write(path,data,null,{signal});
 if(!binding?.version)throw Error(changedWorkbook);
 if(context.storage==='temporary' && !binding.acceptedRevision)throw Error(changedWorkbook);
 const options=context.storage==='temporary'?{previousRevision:binding.acceptedRevision,signal}:{signal};
 return context.files.write(path,data,binding.version,options);
}
