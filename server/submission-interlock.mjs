// One persistent safety bit, not a campaign or transaction journal.
// Only a dedicated private state directory. No public reset or auto-clear
// after crash/uncertain submission; owner must investigate independently.
import {lstatSync,openSync,closeSync,fsyncSync,unlinkSync,constants} from 'node:fs';
import {isAbsolute,join} from 'node:path';
const fail=()=>{throw Error('Submission interlock unavailable');};
export function createSubmissionInterlock(directory){
  if(typeof directory!=='string'||!isAbsolute(directory))fail();
  const marker=join(directory,'submission-pending');
  const directoryCheck=()=>{
    const st=lstatSync(directory);
    if(!st.isDirectory()||st.isSymbolicLink()||(st.mode&0o077)!==0||st.uid!==process.getuid())fail();
  };
  const syncDir=()=>{const fd=openSync(directory,constants.O_RDONLY|constants.O_DIRECTORY|constants.O_NOFOLLOW);try{fsyncSync(fd);}finally{closeSync(fd);}};
  directoryCheck();
  let owned=false,faulted=false;
  function available(){
    if(faulted)return false;
    try{directoryCheck();lstatSync(marker);return false;}
    catch(e){if(e.code!=='ENOENT')return false;
      // Never interpret a missing directory as an absent safety marker.
      try{directoryCheck();return true;}catch{return false;}
    }
  }
  return Object.freeze({
    available,
    begin(){
      if(owned||!available())fail();
      try{
        const f=openSync(marker,constants.O_CREAT|constants.O_EXCL|constants.O_WRONLY|constants.O_NOFOLLOW,0o600);
        try{fsyncSync(f);}finally{closeSync(f);}
        syncDir();owned=true;
      }catch{faulted=true;fail();}
    },
    accepted(){
      if(!owned||faulted)fail();
      try{directoryCheck();const st=lstatSync(marker);
        if(!st.isFile()||st.isSymbolicLink()||st.size!==0||st.uid!==process.getuid()||(st.mode&0o077)!==0)fail();
        unlinkSync(marker);syncDir();owned=false;
      }catch{faulted=true;fail();}
    }
  });
}
