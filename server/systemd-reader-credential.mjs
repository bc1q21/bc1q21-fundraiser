// Permanent private integration credential policy. Each role is fixed.
// An ACL mask is not a group grant. Inspect the actual kernel ACL on the
// already-open descriptor; never chmod, copy, or print credential contents.
import {spawnSync} from 'node:child_process';
import {lstat} from 'node:fs/promises';
export const PRIVATE_READER_DIRECTORY='/run/credentials/bc1q21-fundraiser-private.service';
export const PRIVATE_READER_CREDENTIAL=PRIVATE_READER_DIRECTORY+'/core-reader';
export const PRIVATE_SUBMITTER_CREDENTIAL=PRIVATE_READER_DIRECTORY+'/core-submitter';
export const PRIVATE_PILOT_APPROVAL=PRIVATE_READER_DIRECTORY+'/pilot-approval';
const DIR=PRIVATE_READER_DIRECTORY;
const ACL_PROBE=String.raw`import os, stat, sys
fd=3
s=os.fstat(fd)
if not stat.S_ISREG(s.st_mode) or s.st_uid!=0 or stat.S_IMODE(s.st_mode)!=0o440 or not os.fstatvfs(fd).f_flag & os.ST_RDONLY:
    sys.exit(1)
sys.stdout.write(os.getxattr(fd, 'system.posix_acl_access').hex())`;

// Linux POSIX ACL xattr format: version 2, five little-endian 8-byte
// entries. Accept only root owner read, this specific service UID read,
// zero owning-group and other permissions, and read-only ACL mask.
export function credentialAclIsPrivate(acl,uid){
  if(!Buffer.isBuffer(acl)||acl.length!==44||acl.readUInt32LE(0)!==2||
     !Number.isInteger(uid)||uid<=0||uid>=0xffffffff)return false;
  const expected=[[1,4,0xffffffff],[2,4,uid],[4,0,0xffffffff],[16,4,0xffffffff],[32,0,0xffffffff]];
  return expected.every(([tag,perm,id],i)=>{
    const p=4+8*i;
    return acl.readUInt16LE(p)===tag&&acl.readUInt16LE(p+2)===perm&&acl.readUInt32LE(p+4)===id;
  });
}
export function validPrivateReaderCredential(file,path,st){return validPrivateCredential(file,path,st,PRIVATE_READER_CREDENTIAL);}
export function validPrivateSubmitterCredential(file,path,st){return validPrivateCredential(file,path,st,PRIVATE_SUBMITTER_CREDENTIAL);}
export function validPrivatePilotApproval(file,path,st){return validPrivateCredential(file,path,st,PRIVATE_PILOT_APPROVAL);}
async function validPrivateCredential(file,path,st,expected){
  const uid=process.getuid?.();
  if(path!==expected||process.env.CREDENTIALS_DIRECTORY!==DIR||!uid||
     !st.isFile()||!Number.isInteger(file.fd)||file.fd<0)return false;
  // This exact v255+ private service expects the verified ACL mount.
  // Ordinary credential paths retain their original strict checks elsewhere.
  // ACL compatibility is confined to a root-owned file under the expected
  // private systemd directory, and only a read-only credential mount.
  if(st.uid!==0||(st.mode&0o7777)!==0o440)return false;
  try{
    const d=await lstat(DIR);
    if(!d.isDirectory()||d.uid!==0||(d.mode&0o027))return false;
    const p=spawnSync('/usr/bin/python3',['-I','-B','-c',ACL_PROBE],{
      stdio:['ignore','pipe','ignore',file.fd],encoding:'ascii',timeout:5000,maxBuffer:256,
      env:{PATH:'/usr/bin:/bin',LANG:'C',LC_ALL:'C'}
    });
    if(p.status!==0||p.error||!/^([0-9a-f]{2}){44}$/.test(p.stdout||''))return false;
    return credentialAclIsPrivate(Buffer.from(p.stdout,'hex'),uid);
  }catch{return false;}
}
