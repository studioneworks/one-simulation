# Third-party notices

One Simulation은 아래 오픈소스 소프트웨어를 사용합니다. 각 라이선스 전문은 해당 패키지에 들어 있습니다.

## 웹 앱에 포함되는 코드

| 패키지 | 라이선스 | 저작권 |
| --- | --- | --- |
| [three.js](https://github.com/mrdoob/three.js) | MIT | © 2010–present three.js authors |
| [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) | MIT | © Garrett Johnson |

조도 히트맵의 Turbo 컬러맵 근사식은 Google LLC의 공개 구현(Apache-2.0, Anton Mikhailov)을 바탕으로 합니다.

## 빌드 도구(배포물에 포함되지 않음)

Vite (MIT), vite-plugin-singlefile (MIT), @tauri-apps/cli (Apache-2.0 OR MIT)

## 맥 앱에 포함되는 코드

[Tauri](https://github.com/tauri-apps/tauri) (Apache-2.0 OR MIT), tauri-plugin-dialog (Apache-2.0 OR MIT), serde / serde_json (MIT OR Apache-2.0), libloading (ISC)와 그 의존 크레이트 약 240개.
라이선스 분포는 MIT, Apache-2.0, BSD-3-Clause, ISC, Zlib, Unicode-3.0, MPL-2.0(cssparser, selectors, dtoa-short, option-ext — 수정 없이 사용)이며 GPL 계열은 없습니다.
전체 목록은 `src-tauri/Cargo.lock`에서 확인할 수 있고, `cargo metadata`로 크레이트별 라이선스를 볼 수 있습니다.

### Syphon.framework

맥 앱 안(`Contents/Frameworks/Syphon.framework`)에 [Syphon Framework](https://github.com/Syphon/Syphon-Framework)를 수정 없이 빌드해 넣습니다(Syphon 입력용, 빌드는 `.github/workflows/desktop.yml`).

```
Syphon Framework License:

Copyright 2010 bangnoise (Tom Butterworth) & vade (Anton Marini).
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

* Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.

* Redistributions in binary form must reproduce the above copyright
notice, this list of conditions and the following disclaimer in the
documentation and/or other materials provided with the distribution.

* Neither the name of the Syphon Project nor the names of its contributors
may be used to endorse or promote products derived from this software
without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDERS BE LIABLE FOR ANY
DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## 상표와 데이터

- Epson, Panasonic 및 각 제품명은 해당 회사의 상표입니다. 이 프로젝트는 두 회사와 무관하며, 로고나 제품 이미지를 포함하지 않습니다. 프로젝터 사양은 제조사가 공개한 자료의 수치를 옮긴 것으로, 출처 링크는 `src/data/projectors.js`에 있습니다.
- NDI®는 Vizrt NDI AB의 등록 상표입니다. 이 프로젝트는 NDI SDK나 런타임을 포함·재배포하지 않으며, 사용자가 설치한 런타임을 실행 중에 불러옵니다.
- 앱 아이콘과 로고(`design/logo.svg`)는 이 프로젝트를 위해 새로 만든 것입니다.
- 배우(사람) 모델 `public/actors/*.glb`는 [MakeHuman](http://www.makehumancommunity.org/) 프로젝트의 몸·옷·머리·피부 자산(전부 CC0 1.0, 퍼블릭 도메인)을 [MPFB2](https://github.com/makehumancommunity/mpfb2)로 조합해 만든 것입니다. CC0라 표기 의무는 없지만 출처를 밝혀 둡니다. MakeHuman 로고가 찍힌 옷은 쓰지 않았고, 한 벌(female_casualsuit01)은 로고를 지운 텍스처를 씁니다. 만드는 방법은 `scripts/actors/`에 있습니다. MPFB2(GPL-3.0)와 Blender는 모델을 만들 때만 쓰는 도구이며 배포물에 들어가지 않습니다.
- 모델 파일을 받을 수 없을 때 쓰는 마네킹, 조명 기구, 고보 무늬, 임시 재질 무늬는 외부 파일 없이 코드(`src/scene/actor.js`, `lights.js`, `materials.js`)로 만든 것입니다(MetaHuman·Mixamo 등 미사용).
