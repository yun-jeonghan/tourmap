# TourMap

OpenStreetMap 데이터를 서버에서 가져와 수도권 일부 지역을 지도 위에 시각화하는 작은 웹 앱입니다.

## 실행

```bash
cd /home/openclaw/projects/tourmap
npm start
```

기본 주소:

```text
http://localhost:4173
```

## 구성

- `server.js`: 정적 파일 서빙 + Overpass API 프록시
- `index.html`: 앱 쉘
- `app.js`: 지도 로직
- `styles.css`: 화면 스타일

