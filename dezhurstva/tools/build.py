#!/usr/bin/env python3
"""Сборка: data/schedule.json + data/config.json + tools/template.html → index.html,
календари cal/<врач>.ics и cal/all.ics, файлы files/<месяц>.xlsx и files/<месяц>.pdf (без телефонов).
Запуск из корня репозитория: python3 dezhurstva/tools/build.py (import_xlsx.py вызывает её сам)."""
import datetime as dt, hashlib, json, pathlib, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import make_xlsx, ru_calendar, approval_revision

ROOT = pathlib.Path(__file__).resolve().parent.parent
# Цвета врачей по порядку справочника. Подписи дублируют цвет.
# Keep the colours of existing external calendar subscriptions stable.
CALENDAR_COLORS = ["#82DFCA", "#AFC8FF", "#FCC68B", "#F1B5DF", "#D0B8FF", "#AEE289", "#88DFF5", "#FFABAF", "#FFE2AB", "#ACCDF1"]
# Both the shared calendar and the paired office use this on-screen palette.
COLORS = ["#88E6D2", "#B9D0FF", "#FFC28C", "#FFADAA", "#76D6FF", "#BFE498", "#FFE39F", "#E4F1F9", "#AAD4C5", "#DFD1BA"]
# Версия оформления Excel: поменяли make_xlsx.py — увеличьте, чтобы файлы пересобрались
XLSX_FORMAT = 5
# То же для PDF: поменяли лист печати в make_pdf.py — увеличьте PDF_FORMAT
PDF_FORMAT = 6
# Напоминания: накануне в 19:00 и за час до начала
EVE_HOUR = 19


def fold(line):
    """Строки .ics — не длиннее 75 байт, перенос с пробелом; UTF-8 не режем посреди символа."""
    out, cur = [], b""
    for ch in line:
        b = ch.encode()
        if len(cur) + len(b) > (75 if not out else 74):
            # Keep meaningful whitespace on the next physical line, so git's
            # whitespace check does not mistake an RFC 5545 fold for damage.
            head = cur.rstrip(b" \t")
            if not head:
                raise ValueError("ICS whitespace run cannot be folded safely")
            out.append(head)
            cur = cur[len(head):]
            if len(cur) + len(b) > 74:
                raise ValueError("ICS whitespace run exceeds folded line limit")
        cur += b
    out.append(cur)
    return b"\r\n ".join(out).decode()


def esc(s):
    return s.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def hm(s):
    h, m = s.split(":")
    return int(h), int(m)


def dur_text(mins):
    h, m = divmod(mins, 60)
    return f"{h} ч {m} мин" if m else f"{h} ч"


def shifts(data):
    """Все смены: (дата, врач, начало, конец, выходной ли, предварительный ли график)."""
    for mk, m in data["months"].items():
        # A published invitation must never schedule a clinical shift.
        if approval_revision.pending_work(mk, m):
            continue
        pre = m.get("status") == "preliminary"
        off = set(m["off"])
        for day, who in m["duty"].items():
            d = dt.date.fromisoformat(day)
            a, b = m["shift"]["off" if day in off else "work"]
            start = dt.datetime.combine(d, dt.time(*hm(a)))
            end = dt.datetime.combine(d, dt.time(*hm(b)))
            if end <= start:
                end += dt.timedelta(days=1)
            for w in who:
                yield d, w, start, end, day in off, pre


def ack_events(data, who, tz, stamp):
    """Согласование: без поимённых статусов публикуем только общее условное напоминание."""
    out = []
    for mk, m in data["months"].items():
        c = m.get("confirm") or {}
        count_only = type(c.get('agreedCount')) is int
        if m.get("status") != "preliminary" or who not in c.get("need", []) or (not count_only and who in c.get("confirmed", [])):
            continue
        pub = dt.datetime.fromisoformat(c["published"].replace("Z", "+00:00")).astimezone(dt.timezone(dt.timedelta(hours=5)))
        at = dt.datetime.combine(pub.date() + dt.timedelta(days=1), dt.time(10))
        title = m["title"].split()[0].lower() + " " + m["title"].split()[1]
        summary = f'Дежурства ПСО: согласование графика на {title}' if count_only else f'Дежурства ПСО: подтвердите график на {title}'
        description = ('График остаётся предварительным. Если вы ещё не отвечали, откройте приложение «Дежурства» → «Мои» и ответьте. '
                       'Если ответ уже отправлен, повторять его из-за этого общего напоминания не нужно.' if count_only else
                       'Предварительный график опубликован. Откройте приложение «Дежурства» → «Мои» и нажмите «Согласен» или напишите, что не так.')
        out += ["BEGIN:VEVENT", f"UID:ack-{mk}-v{c['version']}-{who}@dezhurstva.evgk724.github.io", f"DTSTAMP:{stamp}",
                f"DTSTART;TZID={tz}:{at:%Y%m%dT%H%M%S}", f"DTEND;TZID={tz}:{at + dt.timedelta(minutes=15):%Y%m%dT%H%M%S}",
                f"SUMMARY:{esc(summary)}",
                f"DESCRIPTION:{esc(description)}",
                "TRANSP:TRANSPARENT", "BEGIN:VALARM", "ACTION:DISPLAY",
                f"DESCRIPTION:{esc(summary)}", "TRIGGER:PT0M", "END:VALARM", "END:VEVENT"]
    return out


def ics(data, name, items, alarms, color, who=None):
    stamp = data["updated"].split(".")[0].rstrip("Z").replace("-", "").replace(":", "") + "Z"
    tz = data["tz"]
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//evgk724//dezhurstva//RU", "CALSCALE:GREGORIAN",
             "METHOD:PUBLISH", f"X-WR-CALNAME:{esc(name)}", f"X-WR-TIMEZONE:{tz}", f"X-APPLE-CALENDAR-COLOR:{color}",
             "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
             "BEGIN:VTIMEZONE", f"TZID:{tz}", "BEGIN:STANDARD", "DTSTART:19700101T000000",
             "TZOFFSETFROM:+0500", "TZOFFSETTO:+0500", "TZNAME:+05", "END:STANDARD", "END:VTIMEZONE"]
    for d, doc, start, end, off, pre in sorted(items, key=lambda x: (x[2], x[1])):
        mins = int((end - start).total_seconds() // 60)
        kind = ("праздник" if d.weekday() < 5 else "выходной") if off else "будний день"
        t = f"{start:%H:%M}–{end:%H:%M}"
        summary = "Дежурство ПСО" + ("" if alarms else f": {data['doctors'][doc]['name']}") + (" (предварительно)" if pre else "")
        lines += ["BEGIN:VEVENT", f"UID:{d.isoformat()}-{doc}@dezhurstva.evgk724.github.io", f"DTSTAMP:{stamp}",
                  f"DTSTART;TZID={tz}:{start:%Y%m%dT%H%M%S}", f"DTEND;TZID={tz}:{end:%Y%m%dT%H%M%S}",
                  f"SUMMARY:{esc(summary)}", f"DESCRIPTION:{esc(f'{kind.capitalize()}, {t} ({dur_text(mins)}).')}",
                  "TRANSP:OPAQUE"]
        if alarms:
            eve = dt.datetime.combine(d - dt.timedelta(days=1), dt.time(EVE_HOUR))
            before = int((start - eve).total_seconds() // 60)
            h, m = divmod(before, 60)
            lines += ["BEGIN:VALARM", "ACTION:DISPLAY", f"DESCRIPTION:{esc(f'Завтра дежурство ПСО, {start:%H:%M}')}",
                      f"TRIGGER:-PT{h}H{m}M" if m else f"TRIGGER:-PT{h}H", "END:VALARM",
                      "BEGIN:VALARM", "ACTION:DISPLAY", f"DESCRIPTION:{esc(f'Через час дежурство ПСО, {start:%H:%M}')}",
                      "TRIGGER:-PT1H", "END:VALARM"]
        lines.append("END:VEVENT")
    if who:
        lines += ack_events(data, who, tz, stamp)
    lines.append("END:VCALENDAR")
    return "\r\n".join(fold(l) for l in lines) + "\r\n"


def main(artifact_months=None):
    data = json.loads((ROOT / "data" / "schedule.json").read_text())
    # Bind every displayed response to this exact schedule, never only its label.
    # This is rendering metadata; changing counts/status does not alter the hash.
    for month in data['months'].values():
        if month.get('confirm'):
            expected_digest = approval_revision.revision(month, data)
            stored_digest = month['confirm'].get('digest')
            if stored_digest and stored_digest != expected_digest:
                raise ValueError('График изменён без новой версии согласования: сначала publish.py --again')
            month['confirm']['digest'] = expected_digest
    if artifact_months is not None:
        artifact_months = set(artifact_months)
        if not artifact_months <= set(data["months"]):
            raise ValueError("UNKNOWN_ARTIFACT_MONTH")
    ids = list(data["doctors"])
    all_items = list(shifts(data))
    cal = ROOT / "cal"
    cal.mkdir(exist_ok=True)
    if artifact_months != set():
        for i, did in enumerate(ids):
            mine = [x for x in all_items if x[1] == did]
            (cal / f"{did}.ics").write_bytes(ics(data, f"Дежурства ПСО — {data['doctors'][did]['name']}", mine, True,
                                                 CALENDAR_COLORS[i % len(CALENDAR_COLORS)], did).encode())
        for old in cal.glob("*.ics"):
            if old.stem != "all" and old.stem not in ids:
                old.unlink()
        (cal / "all.ics").write_bytes(ics(data, "Дежурства ПСО — все", all_items, False, CALENDAR_COLORS[0]).encode())
    # Excel для вкладки «Файлы»: пересобираем только изменившиеся месяцы
    hp = ROOT / "files" / "hashes.json"
    hashes = json.loads(hp.read_text()) if hp.exists() else {}
    files = {}
    for mk, m in data["months"].items():
        if approval_revision.pending_work(mk, m):
            if mk in hashes or (ROOT / "files" / f"{mk}.xlsx").exists():
                raise ValueError("WORKBOOK_ALREADY_RELEASED")
            continue
        h = hashlib.sha1(json.dumps([XLSX_FORMAT, m, {i: data["doctors"][i]["name"] for i in m["order"]}], ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:12]
        path = ROOT / "files" / f"{mk}.xlsx"
        if artifact_months is not None and mk not in artifact_months:
            # Historical artifacts belong to their previously approved release.
            if mk not in hashes or not path.is_file():
                raise ValueError("HISTORICAL_XLSX_MISSING: " + mk)
            files[mk] = f"files/{mk}.xlsx?v={hashes[mk]}"
            continue
        if hashes.get(mk) != h or not path.exists():
            make_xlsx.public(mk, data)
            hashes[mk] = h
        files[mk] = f"files/{mk}.xlsx?v={h}"
    hp.parent.mkdir(exist_ok=True)
    hp.write_text(json.dumps(hashes, indent=1, sort_keys=True) + "\n")
    # Производственный календарь: от первого опубликованного месяца на 15 месяцев вперёд от сегодняшнего
    start = min([*data["months"], dt.date.today().strftime("%Y-%m")])
    y, m = map(int, start.split("-"))
    end = dt.date.today().replace(day=1)
    end = (end.year + (end.month + 14) // 12, (end.month + 14) % 12 or 12)
    cal = {}
    while (y, m) <= end:
        r = ru_calendar.month(y, m)
        cal[f"{y}-{m:02d}"] = {k: r[k] for k in ("off", "hol", "work", "short", "verified")}
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    cfg_path = ROOT / "data" / "config.json"
    config = json.loads(cfg_path.read_text()) if cfg_path.exists() else {}
    tpl = (ROOT / "tools" / "template.html").read_text()
    def bundle(*names):
        return "\n".join((ROOT / "tools" / name).read_text() for name in names)

    tpl = tpl.replace("/*__INTERFACE__*/", bundle("interface.css", "personal2.css", "history2.css", "upgrade2.css"))
    tpl = tpl.replace("/*__PSO_V2__*/", bundle("personal2.js", "history2.js", "access2.js", "draft2.js"))

    # Keep the editor inside the same installed app. Inputs and credentials never enter the build.
    tpl = tpl.replace("/*__OFFICE_DEVICE__*/", (ROOT / "tools" / "device.js").read_text())
    tpl = tpl.replace("/*__ALERTS__*/", (ROOT / "tools" / "alerts.js").read_text())
    tpl = tpl.replace("/*__OFFICE_EDITOR__*/", bundle("office.js").replace("/*__TARGETS2__*/", bundle("load2.js")))
    office = (ROOT / "tools" / "office.html").read_text()
    office = office.replace("/*__OFFICE_CSS__*/", bundle("office.css", "load2.css"))
    tpl = tpl.replace("<!--__OFFICE_CONTENT__-->", office)

    def page(pdf):
        payload = json.dumps({**data, "colors": COLORS, "cal": cal, "files": files, "pdf": pdf,
                              "config": {"form": config.get("form", {}), "deadline": config.get("deadline", 15),
                                         "weekHours": config.get("week_hours", 39),
                                         "organizer": config.get("organizer"),
                                         "ownerCycle": approval_revision.OWNER_CYCLE}},
                             ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
        (ROOT / "index.html").write_text(tpl.replace("__DATA__", payload))

    # PDF для печати: лист строит make_pdf.py по утверждённому месяцу. files/pdf.json — версия
    # и места под телефоны {месяц: {v, slots: {id: [x, y, ширина]}}} (без номеров — их вписывает телефон организатора)
    pp = ROOT / "files" / "pdf.json"
    pdf = json.loads(pp.read_text()) if pp.exists() else {}
    pdf = {mk: v for mk, v in pdf.items() if mk in data["months"]}
    need = {}
    for mk, m in data["months"].items():
        if approval_revision.pending_work(mk, m):
            if mk in pdf or any((ROOT / "files" / f"{mk}{suffix}.pdf").exists() for suffix in ("", "-print")):
                raise ValueError("PRINT_ALREADY_RELEASED")
            continue
        if artifact_months is not None and mk not in artifact_months:
            if mk not in pdf or not all((ROOT / "files" / f"{mk}{suffix}.pdf").is_file() for suffix in ("", "-print")):
                raise ValueError("HISTORICAL_PDF_MISSING: " + mk)
            continue
        h = hashlib.sha1(json.dumps(["pdf", PDF_FORMAT, m, {i: data["doctors"][i]["name"] for i in m["order"]}], ensure_ascii=False, sort_keys=True).encode()).hexdigest()[:12]
        if pdf.get(mk, {}).get("v") != h or not all((ROOT / "files" / f"{mk}{s}.pdf").exists() for s in ("", "-print")):
            need[mk] = h
            pdf.pop(mk, None)
    page(pdf)
    if need:
        try:
            import make_pdf
            for mk, slots in make_pdf.render(list(need)).items():
                pdf[mk] = {"v": need[mk], "slots": slots}
        except Exception as e:  # нет Playwright или Chromium — страница работает и без PDF, кнопки «PDF» не будет
            print(f"!! PDF не собран ({', '.join(need)}): {e}", file=sys.stderr)
            for mk in need:
                for s in ("", "-print"):
                    (ROOT / "files" / f"{mk}{s}.pdf").unlink(missing_ok=True)
        page(pdf)
    pp.write_text(json.dumps(pdf, indent=1, sort_keys=True) + "\n")
    print(f"→ dezhurstva/index.html, cal/: {len(ids)} врачей + all.ics, смен {len(all_items)}, Excel: {', '.join(files)}, PDF: {', '.join(pdf) or '—'}")


if __name__ == "__main__":
    main()
