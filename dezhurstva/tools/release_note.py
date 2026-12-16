"""Nudge the notification service only after Pages verification.

The run number is public and carries no authorization. The server checks its
own outstanding signed request and the published month. A missed nudge is
recovered by the regular aggregate refresh. Never log addresses or replies.
"""
import json
import os
from pathlib import Path
import re
import urllib.parse
import urllib.request


class GoogleReply(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, new_url):
        url = urllib.parse.urlsplit(new_url)
        if (url.scheme != 'https' or url.hostname != 'script.googleusercontent.com'
                or url.port not in (None, 443) or url.username or url.password):
            raise ValueError('unexpected reply host')
        return super().redirect_request(req, fp, code, msg, headers, new_url)


def notify(run, *, opener=None):
    if not isinstance(run, str) or not re.fullmatch('[1-9][0-9]{4,15}', run):
        raise ValueError('invalid run')
    template = Path(__file__).with_name('template.html').read_text(encoding='utf-8')
    url, = re.findall(r"^const WISH_SIGNALS_URL = '(https://script[.]google[.]com/macros/s/[a-zA-Z0-9_-]+/exec)';$",
                      template, re.MULTILINE)
    body = json.dumps({'op':'released', 'v':1, 'run':run}).encode('ascii')
    request = urllib.request.Request(url, data=body, method='POST',
                                     headers={'Content-Type':'text/plain;charset=UTF-8'})
    client = opener or urllib.request.build_opener(GoogleReply())
    with client.open(request, timeout=18) as response:
        return response.status == 200 and json.loads(response.read(256)).get('ok') is True


if __name__ == '__main__':
    try:
        sent = (os.environ.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
                and os.environ.get('GITHUB_REF') == 'refs/heads/main'
                and os.environ.get('GITHUB_REPOSITORY') == 'EvgK724/test01'
                and notify(os.environ.get('GITHUB_RUN_ID')))
    except Exception:
        sent = False
    print('Release refresh acknowledged' if sent else 'Regular refresh remains enabled')
