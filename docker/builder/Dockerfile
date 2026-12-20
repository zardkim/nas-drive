# Windows 설치 파일과 Mac zip을 만드는 이미지 (electron-builder + wine + Node 24).
# 버전이 바뀌지 않도록 다이제스트로 고정한다. 올릴 때는 다이제스트와 build-builder.sh의 태그를 함께 바꾼다.
FROM electronuserland/builder@sha256:f3a8d451994c881d0972e7b1846ee4d4fdc15eb41fc6b1f350b38cbf99ca90fe
ENV LANG=C.UTF-8 npm_config_update_notifier=false npm_config_fund=false
WORKDIR /project
