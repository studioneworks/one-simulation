# 배우 모델 만들기

`public/actors/*.glb`는 [MakeHuman](http://www.makehumancommunity.org/) 자산(전부 CC0)으로 만든 사람 모델입니다. 다시 만들 일이 있을 때만 씁니다.

1. 파이썬에 `bpy`(Blender 모듈)를 설치하고, [MPFB2](https://github.com/makehumancommunity/mpfb2)의 `src/mpfb`를 Blender 사용자 확장 폴더(`~/.config/blender/<버전>/extensions/user_default/mpfb`)에 복사합니다.
2. MakeHuman 시스템 자산 팩(옷·머리·피부, CC0)을 풀고 그 폴더를 `MH_ASSETS` 환경 변수로 알려 줍니다.
3. `python make-actors.py -- <작업 폴더>` → 사람마다 스킨이 들어간 GLB와 자세 행렬(JSON)이 나옵니다.
4. `python pack-actor.py <작업 폴더>/<키>.glb <작업 폴더>/<키>.poses.json ../../public/actors/<키>.glb` → 앱용으로 줄입니다(본 노드 제거, 자세 행렬 내장, 텍스처 JPEG, 가중치 8비트).

- 사람 구성과 자세는 `make-actors.py`의 `PEOPLE`, `pose()`에 있습니다. 앱 쪽 옷차림 표는 `src/scene/actor.js`의 `LOOKS`입니다.
- MakeHuman 로고가 찍힌 옷(female_casualsuit02, male_casualsuit02·04·06)은 쓰지 않습니다. `female_casualsuit01`은 가슴의 로고를 주변 천 무늬로 덮어 지운 텍스처를 씁니다.
- 자세는 앱이 정점에 직접 적용합니다(`src/scene/people.js`).
