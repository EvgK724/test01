import json
import unittest
from unittest.mock import MagicMock
import urllib.request
from release_note import GoogleReply, notify


class ReleaseNoteTests(unittest.TestCase):
    def test_only_run_number_and_no_authorization(self):
        client=MagicMock()
        response=client.open.return_value.__enter__.return_value
        response.status=200
        response.read.return_value=b'{"ok":true}'
        self.assertTrue(notify('123456789', opener=client))
        req=client.open.call_args.args[0]
        self.assertEqual(req.get_method(), 'POST')
        self.assertEqual(json.loads(req.data), {'v':1,'op':'released','run':'123456789'})
        self.assertEqual(req.host, 'script.google.com')
        self.assertEqual(req.header_items(), [('Content-type', 'text/plain;charset=UTF-8')])
        response.read.return_value=b'{"ok":false}'
        self.assertFalse(notify('123456789', opener=client))

    def test_invalid_run_never_calls_service(self):
        client=MagicMock()
        for run in ('', '0123456', '12345?url=foo', '12345/6', '12345\\n', '7'*17, 12345678, None):
            with self.assertRaises(ValueError):
                notify(run, opener=client)
        client.open.assert_not_called()

    def test_redirect_only_to_google_https(self):
        req=urllib.request.Request('https://script.google.com/', data=b'{}')
        handler=GoogleReply()
        for url in ('https://script.googleusercontent.com.invalid/', 'https://user@script.googleusercontent.com/',
                    'https://script.googleusercontent.com:81/', 'http://script.googleusercontent.com/'):
            with self.assertRaises(ValueError):
                handler.redirect_request(req, None, 302, '', {}, url)
        reply=handler.redirect_request(req, None, 302, '', {}, 'https://script.googleusercontent.com/macros/echo')
        self.assertEqual(reply.get_method(), 'GET')
        self.assertIsNone(reply.data)
