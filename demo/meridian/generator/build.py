"""Regenerate the fictional Meridian data room: python demo/meridian/generator/build.py"""

import sys

import docs_commercial
import docs_corp_fin
import docs_incoming
import docs_misc


def main() -> None:
    for mod in (docs_corp_fin, docs_commercial, docs_misc, docs_incoming):
        mod.build()
    print("data room generated")


if __name__ == "__main__":
    sys.exit(main())
