#!/usr/bin/env python3
"""Публикация месяца, одобренного организатором: черновик compose.py → data/schedule.json → сборка.

Одобренный график становится ПРЕДВАРИТЕЛЬНЫМ: у всех врачей в приложении — уведомление «ознакомьтесь»,
каждый отвечает «Согласен» или «Не согласен» с причиной (ответы — в Google Форму, их сводит confirm.py).
С января 2027 г. после ответов всех врачей окончательный график утверждает ЕЮ в закрытом кабинете. Повторная публикация того же месяца после правок —
новая версия: подтверждения обнуляются, врачи получают новое уведомление.

Только после явного «утверждаю» организатора!
  python3 dezhurstva/tools/publish.py 2026-12 [dezhurstva/private/2026-12-draft.json]
  --final доступен только для архивных месяцев до 2027 года.
Если организатор прислал поправленный Excel: import_xlsx.py ФАЙЛ.xlsx, затем publish.py 2026-12 --again
(новая версия того месяца, что уже в данных). Затем commit и push в main."""
import datetime as dt, json, pathlib, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build, approval_revision

ROOT = pathlib.Path(__file__).resolve().parent.parent


def now():
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    flags = {a for a in sys.argv[1:] if a.startswith("--")}
    if not args:
        sys.exit(__doc__)
    mk = args[0]
    path = ROOT / "data" / "schedule.json"
    data = json.loads(path.read_text())
    cfg_path = ROOT / "data" / "config.json"
    cfg = json.loads(cfg_path.read_text()) if cfg_path.exists() else {}
    old = data["months"].get(mk, {})
    supervised = approval_revision.needs_owner(mk)
    if supervised and ("--final" in flags or old.get("status") == "final"):
        sys.exit("Рабочий график утверждает ЕЮ после ответов врачей. Изменение утверждённой версии заблокировано.")
    if "--again" in flags:
        if not old:
            sys.exit(f"месяца {mk} ещё нет в data/schedule.json")
        month = dict(old)
    else:
        src = pathlib.Path(args[1]) if len(args) > 1 else ROOT / "private" / f"{mk}-draft.json"
        month = json.loads(src.read_text())
    if supervised and (month.get('month') != mk or not month.get('order') or
                       set(month) - {'month','title','duty','order','shift','off','marks','status','version','confirm'}):
        sys.exit("Недопустимый состав данных для публикации")
    unknown = {w for v in month["duty"].values() for w in v} - set(data["doctors"])
    if unknown:
        sys.exit(f"неизвестные врачи: {unknown} — добавьте их в data/schedule.json → doctors")
    # Monotonic through every path, including direct final publication.
    previous = [old.get('version', 0), (old.get('confirm') or {}).get('version', 0)]
    if any(type(v) is not int or v < 0 for v in previous):
        sys.exit('некорректная предыдущая версия графика')
    ver = max(previous) + 1
    month['version'] = ver
    month.pop('finalization', None)
    if "--final" in flags:
        month["status"] = "final"
        month["final_at"] = now()
        month.pop("confirm", None)
    else:
        # A final month can be revised too. Never reuse v1 and old responses.
        org = cfg.get("organizer")
        month["status"] = "preliminary"
        month.pop('final_at', None)
        month.pop('finalization', None)
        month["version"] = ver
        month["confirm"] = {"version": ver, "published": now(), "need": list(month["order"]),
                            "confirmed": [org] if org in month["order"] else [], "disagreed": 0}
        if supervised:
            # Viewing or sharing a draft is never a response on behalf of its author.
            month["confirm"].update(confirmed=[], agreedCount=0, receiptIds=[])
        month['confirm']['digest'] = approval_revision.revision(month, data)
    data["months"][mk] = month
    data["months"] = dict(sorted(data["months"].items()))
    data["updated"] = now()
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
    st = "окончательный" if month["status"] == "final" else f"предварительный, версия {month['version']}"
    print(f"→ {month['title']} в data/schedule.json ({st})")
    # A publication authorizes regeneration of this month only, not a format
    # migration of every previously published month.
    build.main(artifact_months={mk})


if __name__ == "__main__":
    main()
