"""Reviewed-host adapter. Disabled until environment config is explicitly installed.
No private owner Google code or ACL identities are distributed in this package.
"""
import sys,datetime,json,os,pathlib,re,subprocess,time,urllib.request,urllib.parse,urllib.error
from queue_consumer import consume
from delivery import git
from real_renderer import render
from release_boundary import sha
class Redirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,url):
  u=urllib.parse.urlsplit(url)
  if u.scheme!='https' or u.hostname!='script.googleusercontent.com' or u.username or u.password or u.port not in (None,443):raise ValueError('UNAPPROVED_REDIRECT')
  return super().redirect_request(req,fp,code,msg,headers,url)
def endpoint_from_env():
 endpoint=os.environ.get('DUTY_OWNER_READER_URL','')
 if not re.fullmatch(r'https://script\.google\.com/macros/s/[A-Za-z0-9_-]+/exec',endpoint):raise ValueError('APPROVED_READER_NOT_CONFIGURED')
 return endpoint
def fetch(endpoint,action,nonce,approval_id=None):
 if action not in ('catalog','read','final') or not re.fullmatch('[0-9a-f]{32}',nonce):raise ValueError('REQUEST_SCHEMA')
 q={'action':action,'nonce':nonce}
 if action in ('read','final'):
  if not re.fullmatch('[0-9a-f]{32}',approval_id or ''):raise ValueError('APPROVAL_ID')
  q['approvalId']=approval_id
 req=urllib.request.Request(endpoint+'?'+urllib.parse.urlencode(q),headers={'Cache-Control':'no-cache'})
 # These are nonce-bound reads. Never retry a decision or a push here.
 for attempt in range(3):
  try:
   with urllib.request.build_opener(Redirect()).open(req,timeout=30) as r:
    raw=r.read(32769)
    if r.status!=200 or len(raw)>32768:raise ValueError('HTTP_OR_SIZE')
    return json.loads(raw)
  except (urllib.error.URLError,TimeoutError,ConnectionError) as exc:
   if isinstance(exc,urllib.error.HTTPError) and exc.code not in (408,429,500,502,503,504):raise
   if attempt==2:raise
   time.sleep(2**(attempt+1))
def verified_endpoint(repo):
 expected=os.environ.get('DUTY_OWNER_SOURCE_SHA','')
 if os.environ.get('DUTY_OWNER_RUNNER_ENABLED')!='true' or not re.fullmatch('[0-9a-f]{40}',expected):raise ValueError('DEPLOYMENT_NOT_ENABLED')
 # Pin executable sources to reviewed release, while later data-only commits may advance main.
 scope=('dezhurstva/tools','.github/workflows/duty-owner-drafts.yml','.github/workflows/duty-confirmations.yml')
 paths=git(repo,'ls-files',*scope).splitlines()
 pinned=git(repo,'ls-tree','-r','--name-only',expected,'--',*scope).splitlines()
 if set(paths)!=set(pinned):raise ValueError('SOURCE_SET_CHANGED')
 for rel in paths:
  old=subprocess.check_output(['git','show',expected+':'+rel],cwd=repo)
  if (repo/rel).read_bytes()!=old:raise ValueError('SOURCE_PIN_CHANGED')
 return endpoint_from_env()

def main():
 repo=pathlib.Path.cwd();endpoint=verified_endpoint(repo)
 def renderer(d,v,r,h):
  pins={p:sha((repo/p).read_bytes()) for p in git(repo,'ls-files','dezhurstva').splitlines()}
  return render(d,v,r,h,pins)
 def pages(commit):
  subprocess.run([sys.executable,'-B','dezhurstva/tools/pages_release.py','--commit',commit,'--if-needed'],cwd=repo,check=True,capture_output=True)
 result=consume(repo,lambda n:fetch(endpoint,'catalog',n),lambda aid,n:fetch(endpoint,'read',n,aid),lambda:datetime.datetime.now(datetime.timezone.utc),pages,renderer)
 # No approval IDs, endpoint URLs, raw payloads or identities in console output.
 print(json.dumps({'empty':result['empty'],'results':[{'status':r['status'],'pages':r.get('pages'),'organizerReviewRequired':r.get('organizerReviewRequired')} for r in result['results']]}))
 if any(r.get('organizerReviewRequired') or r.get('pages')!='VERIFIED' for r in result['results']):raise ValueError('PUBLISHED_STATE_REQUIRES_REVIEW')
def safe_diagnostic(exc):
 # Fixed labels only. Never print a remote message, path, token or approval ID.
 codes={
  'CATALOG_SCHEMA','CATALOG_STALE','CATALOG_IDS','REVOKED_STALE_OR_UNAPPROVED',
  'HTTP_OR_SIZE','DEPLOYMENT_NOT_ENABLED','SOURCE_SET_CHANGED','SOURCE_PIN_CHANGED',
  'APPROVED_READER_NOT_CONFIGURED','UNAPPROVED_REDIRECT','DIRTY','LOCAL_BASE_CHANGED',
  'DUPLICATE_RECEIPTS','QUEUE_BASE_CONFLICT','QUEUE_BASE_VERSION_CHANGED','SCHEMA',
  'STALE','PAYLOAD','VERSION','HASH','DRAFT','ROSTER','DUTY','OFF','SHIFT',
  'APPROVAL_REUSE_DIFFERENT_PAYLOAD','APPROVAL_SELECTOR_MISMATCH','BASE_VERSION_CHANGED',
  'UNKNOWN_DOCTOR','BASE_CHANGED','SOURCE_PINS_CHANGED','UNSAFE_TRACKED_FILE',
  'WRONG_PUBLICATION_STATE','APPROVED_DRAFT_CHANGED','PRESEEDED_AGREEMENTS','PUBLIC_FIELDS',
  'OTHER_DATA_CHANGED','OTHER_MONTH_CHANGED','PRELIMINARY_HAS_WORKING_FILES',
  'HISTORICAL_ARTIFACT_METADATA_CHANGED','HTML_BINDING','UNEXPECTED_DIFF','APPROVED_VERSION_CHANGED',
  'RENDERER_FILES','RENDERER_ALLOWLIST','PREMATURE_WORKING_FILES','RENDERER_BINDING',
  'STAGED_ALLOWLIST','OWNER_STATE_CHANGED','REMOTE_BASE_CHANGED','PUSH_NOT_CONFIRMED_REBUILD_FROM_REMOTE',
  'PUBLISHED_STATE_REQUIRES_REVIEW','RECEIPT_COMMIT_NOT_FOUND'
 }
 if type(exc) is ValueError and str(exc) in codes:return str(exc)
 if isinstance(exc,urllib.error.HTTPError):return 'HTTP_'+str(exc.code) if exc.code in (401,403,404,408,429,500,502,503,504) else 'HTTP_ERROR'
 if isinstance(exc,(urllib.error.URLError,TimeoutError,ConnectionError)):return 'TRANSPORT'
 if isinstance(exc,json.JSONDecodeError):return 'INVALID_JSON'
 if isinstance(exc,subprocess.CalledProcessError):return 'GIT' if exc.cmd and exc.cmd[0]=='git' else 'BUILD'
 if isinstance(exc,FileNotFoundError):return 'MISSING_FILE'
 if isinstance(exc,KeyError):return 'MISSING_FIELD'
 if isinstance(exc,TypeError):return 'INVALID_TYPE'
 return 'INTERNAL'

if __name__=='__main__':
 try:main()
 except Exception as exc:
  print('Owner draft runner stopped ['+safe_diagnostic(exc)+']. Existing state preserved for verification.')
  raise SystemExit(1)
