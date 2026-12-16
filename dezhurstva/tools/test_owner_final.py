"""Synthetic January cycle tests. Never contact the live reader or forms."""
import copy
import datetime as dt
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
import shutil
from unittest.mock import Mock

import approval_revision as rev
import auto_confirm
import build
import owner_final
import publication_guard
import ru_calendar


class OwnerCycle(unittest.TestCase):
    def setUp(self):
        self.mk = '2027-01'
        self.ids = ['a', 'b', 'c', 'd']
        self.draft = dict(month=self.mk, order=self.ids,
                          off=ru_calendar.month(2027, 1)['off'], marks=[],
                          shift={'work': ['16:18', '08:00'], 'off': ['08:00', '08:00']},
                          duty={f'2027-01-{i:02d}': [self.ids[i % 4]] for i in range(1, 32)})
        self.data = {'updated': '2026-12-16T00:00:00Z', 'tz': 'Asia/Yekaterinburg',
                     'months': {}, 'doctors': {k: {'name': 'Доктор ' + k} for k in self.ids}}
        self.month = {**self.draft, 'title': 'Январь 2027', 'version': 1, 'status': 'preliminary',
                      'confirm': {'version': 1, 'published': '2026-12-16T01:15:00Z', 'need': self.ids,
                                  'confirmed': [], 'agreedCount': 0, 'disagreed': 0, 'receiptIds': []}}
        self.data['months'][self.mk] = self.month
        self.hash = rev.revision(self.month, self.data)
        self.month['confirm']['digest'] = self.hash
        self.aid = 'c' * 32
        self.nonce = 'd' * 32
        self.now = dt.datetime(2026, 12, 16, 4, 30, tzinfo=dt.timezone.utc)
        self.ids_received = [f'00000000-0000-4000-8000-{i:012d}' for i in range(4)]
        self.snapshot = {'receiptIds': self.ids_received, 'agreed': 4, 'disagreed': 0,
                         'digest': self.hash, 'checkedAt': self.now.isoformat(), 'allAgreed': True}
        self.envelope = dict(schema=1, kind='OWNER_FINAL', status='READY', nonce=self.nonce,
                             checkedAt=self.now.isoformat(), approvalId=self.aid, month=self.mk,
                             version=1, digest=self.hash, approvedAt='2026-12-16T04:25:00Z',
                             receiptHash=rev.digest(self.ids_received))

    def decision(self, **override):
        return owner_final.check_decision({**self.envelope, **override}, self.nonce, self.aid,
                                          self.mk, self.month, self.data, self.snapshot, self.now)

    def test_separate_owner_approval(self):
        cold = copy.deepcopy(self.data)
        reader = Mock(return_value=None)
        def run():
            return auto_confirm.transition(None, self.mk, self.month, self.data,
                                           self.snapshot, self.snapshot, self.now, reader)
        self.assertTrue(run())
        self.assertFalse(run())
        self.assertEqual(self.month['status'], 'preliminary')
        self.assertEqual(self.month['confirm']['agreedCount'], 4)
        self.assertEqual(self.month['confirm']['confirmed'], [])
        publication_guard.check(cold, self.data, [])
        self.assertEqual(list(build.shifts(self.data)), [])
        self.assertTrue(build.ack_events(self.data, 'a', self.data['tz'], '20261216T000000Z'))
        reader.return_value = self.decision()
        self.assertTrue(run())
        self.assertEqual(self.month['status'], 'final')
        self.assertEqual(len(list(build.shifts(self.data))), 31)
        self.assertFalse(build.ack_events(self.data, 'a', self.data['tz'], '20261216T000000Z'))
        publication_guard.check(cold, self.data, [])
        self.month['finalization'].pop('ownerDecision')
        with self.assertRaises(ValueError):
            publication_guard.check(cold, self.data, [])

    def test_owner_decision_exact_fields(self):
        for key, value in dict(version=2, digest='f'*64, nonce='x', checkedAt='2026-12-16T02:22:11Z',
                               approvedAt='2026-12-16T01:14:59Z', month='2027-02', approvalId='e'*32,
                               receiptHash='a'*64, note='PRIVATE', schema=True).items():
            with self.subTest(field=key), self.assertRaises(ValueError):
                self.decision(**{key: value})

    def test_declined_changed_or_missing_votes(self):
        reader = Mock(side_effect=AssertionError('must not read owner decision'))
        for patch in [dict(allAgreed=False), dict(receiptIds=self.ids_received[:-1])]:
            auto_confirm.transition(None, self.mk, self.month, self.data, {**self.snapshot, **patch},
                                    self.snapshot, self.now, reader)
            self.assertEqual(self.month['status'], 'preliminary')
        self.assertFalse(reader.called)

    def test_receipt_must_match_draft(self):
        record = dict(month=self.mk, version=1, approvalId=self.aid,
                      payloadHash=rev.digest(dict(approvalId=self.aid, version=1, baseVersion=0, draft=self.draft)))
        self.assertEqual(owner_final.binding([record], self.mk, self.month), self.aid)
        self.month['duty']['2027-01-01'] = ['d']
        for rs in [[], [record], [record, record]]:
            with self.assertRaises(ValueError):
                owner_final.binding(rs, self.mk, self.month)

    def test_january_calendar(self):
        january = ru_calendar.month(2027, 1)
        self.assertTrue(january['verified'])
        self.assertEqual(len(january['off']), 16)
        self.assertIn('2027-01-03', january['off'])
        self.assertEqual(january['workdays'], 15)
        february = ru_calendar.month(2027, 2)
        self.assertIn('2027-02-20', february['short'])
        self.assertIn('2027-02-22', february['off'])

    def test_build_print_only_after_owner(self):
        # Run real publisher and form-free renderer on an isolated throwaway copy.
        from pypdf import PdfReader
        from openpyxl import load_workbook
        with tempfile.TemporaryDirectory() as td:
            root = pathlib.Path(td)
            tools = root / 'tools'
            shutil.copytree(pathlib.Path(__file__).parent, tools, ignore=shutil.ignore_patterns('__pycache__'))
            (root / 'data').mkdir()
            schedule = root / 'data' / 'schedule.json'
            schedule.write_text(json.dumps({**self.data, 'months': {}}))
            (root / 'data/config.json').write_text('{"organizer":"a"}')
            source = root / 'draft.json'
            source.write_text(json.dumps({**self.draft, 'title': 'Январь 2027'}))
            cmd = [sys.executable, str(tools / 'publish.py'), self.mk, str(source)]
            self.assertNotEqual(subprocess.run(cmd + ['--final'], capture_output=True).returncode, 0)
            subprocess.run(cmd, check=True, capture_output=True)
            pre = json.loads(schedule.read_text())['months'][self.mk]
            self.assertEqual(pre['confirm']['agreedCount'], 0)
            self.assertEqual(pre['confirm']['confirmed'], [])
            self.assertIn('preliminary', (root / 'index.html').read_text())
            self.assertFalse(list((root / 'files').glob(self.mk+'*')))
            self.assertNotIn('20270101T0800', (root / 'cal/all.ics').read_text())
            auto_confirm.transition(None, self.mk, self.month, self.data, self.snapshot, self.snapshot,
                                    self.now, lambda *_: self.decision())
            schedule.write_text(json.dumps(self.data, ensure_ascii=False))
            result = subprocess.run([sys.executable, str(tools / 'build.py')], capture_output=True, text=True, check=True)
            for ext in ('.pdf','-print.pdf'):
                path = root / 'files' / (self.mk+ext)
                self.assertTrue(path.is_file(), result.stderr)
                pdf = PdfReader(path, strict=True)
                self.assertEqual(len(pdf.pages), 1)
                self.assertGreater(pdf.pages[0].mediabox.width, pdf.pages[0].mediabox.height)
            wb = load_workbook(root / 'files' / (self.mk+'.xlsx'), read_only=True, data_only=True)
            self.assertEqual(len(wb.worksheets), 1)
            self.assertNotIn('ПРЕДВАРИТЕЛЬНЫЙ', wb.active['A1'].value)
            wb.close()
            self.assertEqual((root / 'cal/all.ics').read_text().count('BEGIN:VEVENT'),31)


if __name__ == '__main__':
    unittest.main()
