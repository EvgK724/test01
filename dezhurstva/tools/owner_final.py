"""Verify the organizer's separate, private decision for the current public roster.

Only the approved-only reader is used. This module does not receive form rows,
doctor names in decisions, notes, links from commands, or private Google credentials.
"""
import datetime as dt
import json
import pathlib
import re
import secrets
import sys

from approval_revision import digest, revision

RECEIPTS = 'publication-receipts.json'
UTC = dt.timezone.utc


def instant(value):
    if not isinstance(value, str):
        raise ValueError('MISSING_TIMESTAMP')
    moment = dt.datetime.fromisoformat(value.replace('Z', '+00:00'))
    if moment.tzinfo is None:
        raise ValueError('MISSING_ZONE')
    return moment.astimezone(UTC)


def binding(receipts, mk, month):
    """Bind to the exact draft sent by the approved queue, not just a month label."""
    matches = [r for r in receipts if r['month'] == mk and r['version'] == month['version']]
    if len(matches) != 1:
        raise ValueError('MISSING_OR_DUPLICATE_PUBLICATION')
    record = matches[0]
    aid = record['approvalId']
    if not re.fullmatch('[0-9a-f]{32}', aid) or type(record['version']) is not int:
        raise ValueError('INVALID_PUBLICATION')
    draft = {k: month[k] for k in ('month', 'order', 'shift', 'off', 'duty', 'marks')}
    if draft['month'] != mk or draft['order'] != month['confirm']['need']:
        raise ValueError('WRONG_ROSTER')
    expected = dict(approvalId=aid, draft=draft, baseVersion=record['version'] - 1,
                    version=record['version'])
    if digest(expected) != record['payloadHash']:
        raise ValueError('PUBLICATION_CHANGED')
    return aid


def check_decision(reply, nonce, aid, mk, month, data, snapshot, now):
    base = {'schema', 'kind', 'status', 'nonce', 'checkedAt'}
    if (not isinstance(reply, dict) or type(reply.get('schema')) is not int or
            reply['schema'] != 1 or reply.get('kind') != 'OWNER_FINAL' or reply.get('nonce') != nonce):
        raise ValueError('FINAL_SCHEMA')
    checked = instant(reply['checkedAt'])
    if not 0 <= (now - checked).total_seconds() <= 120:
        raise ValueError('STALE_FINAL')
    if reply.get('status') == 'UNAVAILABLE' and set(reply) == base:
        return None
    if set(reply) != base | {'approvalId', 'month', 'version', 'digest', 'approvedAt', 'receiptHash'}:
        raise ValueError('FINAL_FIELDS')
    ids = snapshot['receiptIds']
    if (reply['status'] != 'READY' or reply['approvalId'] != aid or reply['month'] != mk or
            type(reply['version']) is not int or reply['version'] != month['version'] or
            reply['digest'] != revision(month, data) or reply['digest'] != snapshot['digest'] or
            not snapshot['allAgreed'] or len(ids) != len(month['confirm']['need']) or
            ids != sorted(set(ids)) or reply['receiptHash'] != digest(ids)):
        raise ValueError('FINAL_BINDING')
    if not instant(month['confirm']['published']) <= instant(reply['approvedAt']) <= checked:
        raise ValueError('APPROVAL_TIME')
    # Do not publish a private URL, identity, individual responses or server reply.
    return {'approvedAt': reply['approvedAt'], 'receiptHash': reply['receiptHash']}


def read_decision(path, mk, month, data, snapshot):
    # Reuse the pinned deployment and restricted redirect handler of the delivery queue.
    here = pathlib.Path(__file__).resolve().parent
    sys.path.insert(0, str(here / 'owner_bridge'))
    try:
        import runner
    finally:
        sys.path.pop(0)
    repo = here.parents[1]
    if path.resolve() != repo / 'dezhurstva/data/schedule.json':
        raise ValueError('NOT_RELEASE_SCHEDULE')
    endpoint = runner.verified_endpoint(repo)
    aid = binding(json.loads(path.with_name(RECEIPTS).read_text()), mk, month)
    nonce = secrets.token_hex(16)
    reply = runner.fetch(endpoint, 'final', nonce, aid)
    return check_decision(reply, nonce, aid, mk, month, data, snapshot, dt.datetime.now(UTC))


def verify_public_decision(month):
    """Independent release check for the final metadata and its chronology."""
    meta = month['finalization'].get('ownerDecision')
    if (not isinstance(meta, dict) or set(meta) != {'approvedAt', 'receiptHash'} or
            not re.fullmatch('[0-9a-f]{64}', meta['receiptHash']) or
            not instant(month['confirm']['published']) <= instant(meta['approvedAt']) <= instant(month['final_at'])):
        raise ValueError('MISSING_OWNER_DECISION')
