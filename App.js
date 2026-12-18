import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, Pressable, Switch, Modal, TextInput,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as NavigationBar from 'expo-navigation-bar';
import { colors, radius, padding } from './src/theme';
import { initialDogs, fmtNum, fmtSteps, fmtActive, effectiveHourly, nowTimeLabel } from './src/data';
import { scanAndConnect } from './src/ble';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORAGE_KEY = 'meongbogi-state-v1';

const DATE_OFFSETS = [-6, -5, -4, -3, -2, -1, 0];
const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

function dateOf(offset) {
  return new Date(2026, 11, 18 + offset);
}

function BarChart({ values, maxHeight = 150, selectedIndex = -1, onSelect }) {
  const max = Math.max(...values, 1);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: maxHeight, gap: 5 }}>
      {values.map((v, i) => (
        <Pressable
          key={i}
          onPress={() => onSelect && onSelect(i)}
          style={{
            flex: 1,
            height: Math.max(4, (v / max) * (maxHeight - 6)),
            backgroundColor: i === selectedIndex ? colors.point : '#DDEFE6',
            borderTopLeftRadius: 6, borderTopRightRadius: 6,
          }}
        />
      ))}
    </View>
  );
}

function App() {
  const insets = useSafeAreaInsets();
  /* 갤럭시 시스템 네비게이션 바 숨기기 (스와이프 시에만 잠깐 표시) */
  useEffect(() => {
    (async () => {
      try {
        await NavigationBar.setVisibilityAsync('hidden');
        await NavigationBar.setBehaviorAsync('overlay-swipe');
      } catch (e) { /* Expo Go 등 미지원 환경 무시 */ }
    })();
  }, []);

  const [dogs, setDogs] = useState(initialDogs);
  const [dogId, setDogId] = useState(initialDogs[0].id);
  const dog = dogs.find((d) => d.id === dogId) || dogs[0];

  const [tab, setTab] = useState('home');
  const [connected, setConnected] = useState(true);
  const [battery, setBattery] = useState(78);
  const [walking, setWalking] = useState(false);
  const [sessionSteps, setSessionSteps] = useState(0);
  const [sessionSec, setSessionSec] = useState(0);
  const batteryTick = useRef(0);

  const [dateOffset, setDateOffset] = useState(0);
  const [selectedHour, setSelectedHour] = useState(new Date().getHours());
  const [statRange, setStatRange] = useState('week');
  const [goalDraft, setGoalDraft] = useState(dog.goal);
  const [lastSync, setLastSync] = useState('오전 09:12');

  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef(null);
  const showToast = (msg) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 2200);
  };

  useEffect(() => { setGoalDraft(dog.goal); }, [dogId]); // eslint-disable-line react-hooks/exhaustive-deps

  // 1~3. 실시간 걸음 수 / 일일 누적 / 활동 시간 (BLE 수신 시뮬레이션: 1초 틱)
  useEffect(() => {
    if (!walking) return undefined;
    const timer = setInterval(() => {
      const nowH = new Date().getHours();
      const add = 4 + Math.floor(Math.random() * 3);
      setDogs((prev) => prev.map((d) =>
        d.id === dogId
          ? { ...d, steps: d.steps + add, activeSec: d.activeSec + 1, hourly: d.hourly.map((v, i) => (i === nowH ? v + add : v)) }
          : d));
      setSessionSteps((s) => s + add);
      setSessionSec((s) => s + 1);
      setSelectedHour(nowH);
      batteryTick.current += 1;
      if (batteryTick.current >= 15) {
        batteryTick.current = 0;
        setBattery((b) => Math.max(0, b - 1));
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [walking, dogId]);

  const stopWalk = (silent) => {
    if (!walking) return;
    setWalking(false);
    if (!silent) showToast(`산책 종료 · ${fmtSteps(sessionSteps)} · ${fmtActive(sessionSec)} 측정됐어요`);
    setSessionSteps(0); setSessionSec(0); batteryTick.current = 0;
  };

  const selectDog = (id) => {
    if (walking) stopWalk(true);
    setDogId(id);
    const d = dogs.find((x) => x.id === id);
    if (d) showToast(`${d.name}(이)가 선택됐어요`);
  };

  const toggleWalk = () => {
    if (walking) { stopWalk(false); return; }
    if (!connected) { showToast('먼저 블루투스로 기기를 연결해 주세요'); return; }
    setDateOffset(0);
    setWalking(true);
    showToast('산책을 시작했어요 · 실시간 측정 중');
  };

  const doSync = () => {
    if (!connected) { showToast('블루투스 기기에 연결한 뒤 동기화해 주세요'); return; }
    const nowH = new Date().getHours();
    setDogs((prev) => prev.map((d) =>
      d.id === dogId ? { ...d, steps: d.steps + 120, hourly: d.hourly.map((v, i) => (i === nowH ? v + 120 : v)) } : d));
    setLastSync(nowTimeLabel());
    showToast('동기화 완료 · 걸음 수가 업데이트됐어요');
  };

  const toggleConnect = async () => {
    if (connected) {
      if (walking) stopWalk(true);
      setConnected(false);
      showToast('기기 연결이 해제됐어요');
    } else {
      const r = await scanAndConnect();
      setBattery(r.battery);
      setConnected(true);
      showToast(`${r.deviceId}에 연결됐어요`);
    }
  };

  // 5. 날짜별 기록
  const effHourly = useMemo(() => effectiveHourly(dog, dateOffset), [dog, dateOffset]);
  const effTotal = effHourly.reduce((a, b) => a + b, 0);
  const peakHour = effHourly.indexOf(Math.max(...effHourly));
  const selDate = dateOf(dateOffset);

  // 6. 통계
  const statData = useMemo(() => {
    const enrich = (base) => {
      const total = base.values.reduce((a, b) => a + b, 0);
      const days = base.values.length || 1;
      return {
        ...base,
        total: fmtNum(total),
        avgActive: base.avgActiveLabel || `${(parseFloat(base.time) / days).toFixed(1)}시간`,
        achieveDays: `${base.values.filter((v) => v >= dog.goal).length}일`,
      };
    };
    if (statRange === 'day') {
      const vals = dog.hourly.filter((_, i) => i % 2 === 0);
      return enrich({ avg: fmtNum(dog.steps), time: fmtActive(dog.activeSec), avgActiveLabel: fmtActive(dog.activeSec), rate: `${Math.min(100, Math.round(dog.steps / dog.goal * 100))}%`, title: '시간대별 걸음 수', values: vals, delta: '어제보다 +12%', tip: '가장 활발한 시간대의 산책 패턴을 유지해 보세요.' });
    }
    if (statRange === 'month') {
      return enrich({ avg: '7,410', time: '38.6시간', rate: '61%', title: '최근 15일 걸음 수', values: [6800, 7200, 7100, 7600, 7300, 7900, 8200, 7800, 7500, 8100, 8400, 8000, 7700, 8300, 8600], delta: '지난달보다 +4%', tip: '한 달 평균이 꾸준히 오르고 있어요. 주말 산책이 평균을 끌어올리고 있어요.' });
    }
    return enrich({ avg: '7,820', time: '9.4시간', rate: '64%', title: '최근 7일 걸음 수', values: [7200, 8100, 6900, 8400, 7600, 9200, 8500], delta: '지난주보다 +8%', tip: '이번 주 평균 걸음이 늘었어요. 평소 산책 시간을 유지하면 목표 달성에 가까워져요.' });
  }, [statRange, dog]);

  const goalPct = Math.min(100, Math.round(dog.steps / dog.goal * 100));

  const [toggles, setToggles] = useState({ autoReconnect: true, goalAlarm: true, disconnectAlarm: true, lowBattery: false });

  /* 로컬 저장: 앱 재실행 시 프로필·기록·설정 유지 (서버 미사용) */
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEY);
        if (raw) {
          const s = JSON.parse(raw);
          if (Array.isArray(s.dogs) && s.dogs.length) {
            setDogs(s.dogs);
            if (s.dogs.some((d) => d.id === s.dogId)) setDogId(s.dogId);
            if (typeof s.battery === 'number') setBattery(s.battery);
            if (s.toggles) setToggles(s.toggles);
            if (s.lastSync) setLastSync(s.lastSync);
            setGoalDraft((s.dogs.find((d) => d.id === s.dogId) || s.dogs[0]).goal);
          }
        }
      } catch (e) { /* 저장 데이터가 없으면 기본값 사용 */ } finally { setLoaded(true); }
    })();
  }, []);
  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ dogs, dogId, battery, toggles, lastSync })).catch(() => {});
  }, [loaded, dogs, dogId, battery, toggles, lastSync]);

  const resetAllData = async () => {
    if (walking) stopWalk(true);
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
    setDogs(initialDogs); setDogId(initialDogs[0].id); setGoalDraft(initialDogs[0].goal);
    setBattery(78); setLastSync('오전 09:12');
    setToggles({ autoReconnect: true, goalAlarm: true, disconnectAlarm: true, lowBattery: false });
    showToast('저장된 데이터를 초기화했어요');
  };
  const [addVisible, setAddVisible] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newName, setNewName] = useState('');
  const [newBreed, setNewBreed] = useState('');
  const [newWeight, setNewWeight] = useState('');
  const [newBirth, setNewBirth] = useState('');
  const [newGender, setNewGender] = useState('수컷');

  const openAdd = () => {
    setEditingId(null); setConfirmDelete(false);
    setNewName(''); setNewBreed(''); setNewWeight(''); setNewBirth(''); setNewGender('수컷');
    setAddVisible(true);
  };
  const openEdit = () => {
    setEditingId(dog.id); setConfirmDelete(false);
    setNewName(dog.name); setNewBreed(dog.breed || ''); setNewWeight(dog.weight || '');
    setNewBirth(dog.birth || ''); setNewGender(dog.gender || '수컷');
    setAddVisible(true);
  };
  const deleteDog = () => {
    if (dogs.length <= 1) { showToast('마지막 반려견은 삭제할 수 없어요'); return; }
    if (!confirmDelete) { setConfirmDelete(true); showToast('삭제하려면 한 번 더 눌러 주세요'); return; }
    if (walking) stopWalk(true);
    const rest = dogs.filter((d) => d.id !== dogId);
    setDogs(rest); setDogId(rest[0].id); setConfirmDelete(false);
    showToast(`${dog.name}(이)가 삭제됐어요`);
  };

  const saveDogForm = () => {
    const name = newName.trim();
    if (!name) { showToast('반려견 이름을 입력해 주세요'); return; }
    const breed = newBreed.trim() || '반려견';
    const weight = newWeight.trim();
    const fields = { name, breed, weight, birth: newBirth.trim(), gender: newGender, meta: [breed, weight].filter(Boolean).join(' · ') };
    if (editingId) {
      setDogs((prev) => prev.map((d) => (d.id === editingId ? { ...d, ...fields } : d)));
      showToast(`${name} 프로필이 수정됐어요`);
    } else {
      const nd = { id: Date.now(), ...fields, deviceId: `MEONGB0GI-A${dogs.length + 1}`, emoji: '🐶', steps: 0, goal: 10000, activeSec: 0, hourly: Array(24).fill(0) };
      setDogs((prev) => [...prev, nd]);
      setDogId(nd.id);
      showToast(`${name}(이)가 추가됐어요`);
    }
    setAddVisible(false);
  };

  const cardStyle = styles.card;

  const renderHome = () => (
    <View>
      <Text style={styles.h1}>오늘도 산책했나요?</Text>
      <Text style={styles.desc}>GPS 없이 블루투스로만 걸음 수와 활동량을 확인해요.</Text>

      <View style={cardStyle}>
        <View style={styles.row}>
          <View style={styles.avatar}><Text style={{ fontSize: 24 }}>{dog.emoji}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.dogName}>{dog.name}</Text>
            <Text style={styles.subText}>{[dog.breed, dog.weight, dog.deviceId].filter(Boolean).join(' · ') || dog.meta}</Text>
            <Text style={styles.subText}>{connected ? '기기 연결됨' : '기기 연결 끊김'}</Text>
          </View>
          {dogs.map((d) => (
            <Pressable key={d.id} onPress={() => selectDog(d.id)} style={[styles.dogChip, d.id === dogId && styles.dogChipOn]}>
              <Text style={[styles.dogChipText, d.id === dogId && styles.dogChipTextOn]}>{d.name}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={[cardStyle, styles.mintCard]}>
        <View style={styles.cardHead}><Text style={styles.cardTitle}>오늘의 걸음 수</Text><Text style={styles.subText}>{goalPct}% 달성</Text></View>
        <View style={styles.row}>
          <View style={styles.ring}>
            <Text style={styles.ringNum}>{fmtNum(dog.steps)}</Text>
            <Text style={styles.subText}>steps</Text>
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.goalRow}><Text style={styles.subText}>일일 목표</Text><Text style={styles.bold}>{fmtSteps(dog.goal)}</Text></View>
            <View style={styles.goalRow}><Text style={styles.subText}>남은 걸음</Text><Text style={styles.bold}>{fmtSteps(Math.max(0, dog.goal - dog.steps))}</Text></View>
            <View style={styles.goalRow}><Text style={styles.subText}>목표까지</Text><Text style={styles.bold}>{goalPct >= 100 ? '목표 달성! 🎉' : goalPct >= 80 ? '조금만 더!' : '천천히 걸어봐요'}</Text></View>
            <View style={styles.progress}><View style={[styles.progressBar, { width: `${goalPct}%` }]} /></View>
          </View>
        </View>
      </View>

      <View style={styles.grid2}>
        <View style={styles.statCard}>
          <Text style={styles.subText}>● 오늘의 활동 시간</Text>
          <Text style={styles.statNum}>{fmtActive(dog.activeSec)}</Text>
          <Text style={styles.subText}>운동 시간 기준</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.subText}>● 현재 상태</Text>
          <Text style={styles.statNum}>{walking ? '걷는 중' : '쉬는 중'}</Text>
          <Text style={styles.subText}>{walking ? `실시간 측정 중 · +${fmtNum(sessionSteps)}보 · ${fmtActive(sessionSec)}` : '움직임이 거의 없어요'}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.subText}>기기 연결</Text>
          <Text style={[styles.statNum, { fontSize: 16, marginTop: 14 }]}>{connected ? 'BLE 연결됨' : '연결 끊김'}</Text>
          <Text style={styles.subText}>MEONGB0GI-A1</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.subText}>배터리 잔량</Text>
          <Text style={styles.statNum}>{battery}%</Text>
          <View style={styles.progress}><View style={[styles.progressBar, { width: `${battery}%` }]} /></View>
        </View>
      </View>

      <View style={cardStyle}>
        <View style={styles.cardHead}><Text style={styles.cardTitle}>시간대별 활동</Text><Text style={styles.subText}>오늘</Text></View>
        <BarChart values={dog.hourly.filter((_, i) => i % 2 === 0)} maxHeight={64} />
        <View style={styles.hoursLabel}><Text style={styles.subText}>00시</Text><Text style={styles.subText}>06시</Text><Text style={styles.subText}>12시</Text><Text style={styles.subText}>18시</Text><Text style={styles.subText}>24시</Text></View>
      </View>

      <View style={[cardStyle, styles.row]}>
        <Text style={{ fontSize: 22 }}>📶</Text>
        <View style={{ flex: 1 }}>
          <Text style={styles.bold}>멍보기 기기</Text>
          <Text style={styles.subText}>마지막 동기화 · {lastSync}</Text>
        </View>
        <Text style={styles.subText}>{connected ? '신호 좋음' : '신호 없음'}</Text>
      </View>

      <View style={styles.btnRow}>
        <Pressable style={styles.btn} onPress={doSync}><Text style={styles.btnText}>지금 동기화</Text></Pressable>
        <Pressable style={[styles.btn, styles.btnMint]} onPress={toggleWalk}>
          <Text style={[styles.btnText, styles.btnMintText]}>{walking ? '산책 종료' : connected ? '산책 시작' : '연결 후 시작'}</Text>
        </Pressable>
      </View>
    </View>
  );

  const renderActivity = () => (
    <View>
      <Text style={styles.h1}>활동 기록</Text>
      <Text style={styles.desc}>날짜와 시간대별로 걸음 수와 활동량을 확인하세요.</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
        {DATE_OFFSETS.map((off) => {
          const dt = dateOf(off);
          const on = off === dateOffset;
          return (
            <Pressable key={off} onPress={() => setDateOffset(off)} style={[styles.dateChip, on && styles.dateChipOn]}>
              <Text style={[styles.subText, on && { color: '#B9C4BE' }]}>{off === 0 ? '오늘' : DAY_LABELS[dt.getDay()]}</Text>
              <Text style={[styles.dateNum, on && { color: '#fff' }]}>{dt.getDate()}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={cardStyle}>
        <View style={styles.cardHead}>
          <Text style={styles.cardTitle}>{selDate.getMonth() + 1}월 {selDate.getDate()}일</Text>
          <Text style={styles.subText}>{fmtSteps(effTotal)}</Text>
        </View>
        <View style={styles.rowBet}>
          <Text style={styles.subText}>목표 달성률 {Math.min(100, Math.round(effTotal / dog.goal * 100))}%</Text>
          <Text style={styles.subText}>목표 {fmtSteps(dog.goal)} · 활동 시간 {fmtActive(Math.round(effTotal / 83))}</Text>
        </View>
        <BarChart values={effHourly} maxHeight={170} selectedIndex={selectedHour} onSelect={setSelectedHour} />
        <View style={styles.hoursLabel}><Text style={styles.subText}>0시</Text><Text style={styles.subText}>6시</Text><Text style={styles.subText}>12시</Text><Text style={styles.subText}>18시</Text><Text style={styles.subText}>24시</Text></View>
      </View>

      <View style={[cardStyle, styles.mintCard, styles.row]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.mintLabel}>선택한 시간 · {String(selectedHour).padStart(2, '0')}시</Text>
          <Text style={styles.detailNum}>{fmtSteps(effHourly[selectedHour] || 0)}</Text>
          <Text style={styles.subText}>{selectedHour === peakHour && effHourly[selectedHour] > 0 ? '가장 활발했던 시간대예요' : (effHourly[selectedHour] < 200 ? '주로 쉬었던 시간대예요' : '산책·활동이 있던 시간대예요')}</Text>
        </View>
        <View>
          <Text style={styles.subText}>활동 시간</Text>
          <Text style={styles.boldLg}>{Math.round((effHourly[selectedHour] || 0) / 83)}분</Text>
        </View>
      </View>

      <View style={styles.grid2}>
        <View style={styles.statCard}><Text style={styles.subText}>하루 총 활동 시간</Text><Text style={styles.statNum}>{fmtActive(Math.round(effTotal / 83))}</Text></View>
        <View style={styles.statCard}><Text style={styles.subText}>가장 활발한 시간</Text><Text style={styles.statNum}>{String(peakHour).padStart(2, '0')}시</Text><Text style={styles.subText}>평균 {fmtNum(effHourly[peakHour] || 0)}보/시간</Text></View>
      </View>
    </View>
  );

  const renderStats = () => (
    <View>
      <Text style={styles.h1}>활동 통계</Text>
      <Text style={styles.desc}>일간 · 주간 · 월간 걸음 수 변화를 한눈에 확인하세요.</Text>
      <View style={styles.segmented}>
        {[['day', '일간'], ['week', '주간'], ['month', '월간']].map(([key, label]) => (
          <Pressable key={key} onPress={() => setStatRange(key)} style={[styles.segBtn, statRange === key && styles.segBtnOn]}>
            <Text style={[styles.segText, statRange === key && styles.segTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.grid3}>
        <View style={styles.statCardSm}><Text style={styles.subText}>총 걸음 수</Text><Text style={styles.statNumSm}>{statData.total}</Text></View>
        <View style={styles.statCardSm}><Text style={styles.subText}>평균 걸음 수</Text><Text style={styles.statNumSm}>{statData.avg}</Text></View>
        <View style={styles.statCardSm}><Text style={styles.subText}>목표 달성률</Text><Text style={styles.statNumSm}>{statData.rate}</Text></View>
      </View>
      <View style={styles.grid3}>
        <View style={styles.statCardSm}><Text style={styles.subText}>총 활동 시간</Text><Text style={styles.statNumSm}>{statData.time}</Text></View>
        <View style={styles.statCardSm}><Text style={styles.subText}>평균 활동 시간</Text><Text style={styles.statNumSm}>{statData.avgActive}</Text></View>
        <View style={styles.statCardSm}><Text style={styles.subText}>목표 달성 일수</Text><Text style={styles.statNumSm}>{statData.achieveDays}</Text></View>
      </View>
      <View style={cardStyle}>
        <View style={styles.cardHead}><Text style={styles.cardTitle}>{statData.title}</Text><Text style={styles.subText}>보</Text></View>
        <BarChart values={statData.values} maxHeight={150} />
        <View style={styles.rowBet}><Text style={styles.subText}>걸음 수 변화</Text><Text style={styles.delta}>{statData.delta}</Text></View>
      </View>
      <View style={styles.note}><Text>💡  </Text><Text style={styles.noteText}>{statData.tip}</Text></View>
    </View>
  );

  const renderDogs = () => (
    <View>
      <Text style={styles.h1}>반려견</Text>
      <Text style={styles.desc}>여러 마리의 프로필과 일일 목표를 관리하세요.</Text>
      {dogs.map((d) => (
        <Pressable key={d.id} onPress={() => selectDog(d.id)} style={[cardStyle, styles.row, d.id === dogId && styles.selectedCard]}>
          <View style={styles.avatar}><Text style={{ fontSize: 24 }}>{d.emoji}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.dogName}>{d.name}</Text>
            <Text style={styles.subText}>{[d.breed || d.meta, d.weight, d.gender].filter(Boolean).join(' · ')}</Text>
            <Text style={styles.subText}>{[d.birth && `생일 ${d.birth}`, d.deviceId && `기기 ${d.deviceId}`].filter(Boolean).join(' · ')}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.bold}>{fmtNum(d.steps)}</Text>
            <Text style={styles.subText}>오늘 걸음 수</Text>
          </View>
        </Pressable>
      ))}
      <Pressable style={[styles.btn, styles.btnMint, { marginBottom: 12 }]} onPress={openAdd}>
        <Text style={[styles.btnText, styles.btnMintText]}>+ 반려견 추가</Text>
      </Pressable>
      <View style={[styles.btnRow, { marginBottom: 12 }]}>
        <Pressable style={[styles.btn, styles.btnMint]} onPress={openEdit}><Text style={[styles.btnText, styles.btnMintText]}>{dog.name} 프로필 수정</Text></Pressable>
        <Pressable style={[styles.btn, confirmDelete ? { backgroundColor: '#FBE7E7' } : styles.btnMint]} onPress={deleteDog}>
          <Text style={[styles.btnText, confirmDelete ? { color: colors.danger } : styles.btnMintText]}>{confirmDelete ? '정말 삭제할까요?' : '반려견 삭제'}</Text>
        </Pressable>
      </View>

      <View style={cardStyle}>
        <View style={styles.cardHead}><Text style={styles.cardTitle}>일일 목표 설정</Text><Text style={styles.subText}>{dog.name}</Text></View>
        <View style={styles.rowBet}>
          <Text style={styles.subText}>하루 목표 걸음 수</Text>
          <Text style={styles.goalVal}>{fmtSteps(goalDraft)}</Text>
        </View>
        <View style={styles.btnRow}>
          <Pressable style={[styles.btn, styles.btnMint]} onPress={() => setGoalDraft((g) => Math.max(3000, g - 500))}><Text style={[styles.btnText, styles.btnMintText]}>− 500보</Text></Pressable>
          <Pressable style={[styles.btn, styles.btnMint]} onPress={() => setGoalDraft((g) => Math.min(20000, g + 500))}><Text style={[styles.btnText, styles.btnMintText]}>+ 500보</Text></Pressable>
        </View>
        <View style={styles.chipRow}>
          {[5000, 10000, 15000].map((v) => (
            <Pressable key={v} onPress={() => setGoalDraft(v)} style={[styles.dogChip, goalDraft === v && styles.dogChipOn]}>
              <Text style={[styles.dogChipText, goalDraft === v && styles.dogChipTextOn]}>{fmtNum(v)}보</Text>
            </Pressable>
          ))}
        </View>
        <Pressable style={[styles.btn, { marginTop: 8 }]} onPress={() => {
          setDogs((prev) => prev.map((d) => (d.id === dogId ? { ...d, goal: goalDraft } : d)));
          showToast(`일일 목표가 ${fmtSteps(goalDraft)}으로 저장됐어요`);
        }}><Text style={styles.btnText}>목표 저장</Text></Pressable>
      </View>
      <View style={styles.note}><Text>🐕  </Text><Text style={styles.noteText}>견종과 체중을 등록하면 기기 센서 보정에 도움이 됩니다.</Text></View>
    </View>
  );

  const settingRow = (title, desc, right) => (
    <View style={styles.settingRow}>
      <View style={{ flex: 1 }}><Text style={styles.bold}>{title}</Text><Text style={styles.subText}>{desc}</Text></View>
      {right}
    </View>
  );

  const renderSettings = () => (
    <View>
      <Text style={styles.h1}>설정</Text>
      <Text style={styles.desc}>블루투스 기기 연결과 앱 환경을 설정하세요.</Text>

      <View style={[cardStyle, styles.mintCard]}>
        <View style={[styles.row, { marginBottom: 14 }]}>
          <View style={styles.avatar}><Text style={{ fontSize: 22 }}>📶</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.bold}>MEONGB0GI-A1</Text>
            <Text style={styles.subText}>{connected ? 'BLE 연결됨 · 신호 좋음' : 'BLE 연결 끊김 · 재연결 대기 중'}</Text>
          </View>
        </View>
        <Pressable style={styles.btn} onPress={toggleConnect}><Text style={styles.btnText}>{connected ? '기기 연결 해제' : '기기 다시 연결'}</Text></Pressable>
        <View style={{ marginTop: 14 }}>
          <View style={styles.rowBet}><Text style={styles.mintLabel}>기기 배터리</Text><Text style={styles.bold}>{battery}%</Text></View>
          <View style={[styles.progress, { backgroundColor: '#fff' }]}><View style={[styles.progressBar, { width: `${battery}%` }]} /></View>
        </View>
      </View>

      <View style={cardStyle}>
        <Text style={styles.cardTitle}>기기 및 동기화</Text>
        {settingRow('자동 재연결', '블루투스 범위로 돌아오면 자동 연결',
          <Switch value={toggles.autoReconnect} onValueChange={(v) => setToggles((t) => ({ ...t, autoReconnect: v }))} trackColor={{ true: colors.point }} />)}
        {settingRow('데이터 동기화', `마지막 동기화 · ${lastSync}`,
          <Pressable style={styles.smallBtn} onPress={doSync}><Text style={styles.smallBtnText}>동기화</Text></Pressable>)}
        {settingRow('펌웨어 확인', '최신 버전입니다 · v1.2.0', <Text style={styles.subText}>확인됨</Text>)}
        {settingRow('주변 기기 검색', `${dog.name} 전용 기기 · ${dog.deviceId || 'MEONGB0GI-A1'}`,
          <Pressable style={styles.smallBtn} onPress={async () => { const r = await scanAndConnect(); setBattery(r.battery); setConnected(true); showToast(`${r.deviceId} 기기를 찾았어요`); }}><Text style={styles.smallBtnText}>검색</Text></Pressable>)}
        {settingRow('기기 초기화', '기기 설정만 초기화합니다. 앱 기록은 유지됩니다.',
          <Pressable style={styles.smallBtn} onPress={() => showToast('기기 초기화가 완료됐어요 (시뮬레이션)')}><Text style={styles.smallBtnText}>초기화</Text></Pressable>)}
      </View>

      <View style={cardStyle}>
        <Text style={styles.cardTitle}>알림</Text>
        {settingRow('목표 달성 알림', '일일 목표를 채우면 알려드려요',
          <Switch value={toggles.goalAlarm} onValueChange={(v) => setToggles((t) => ({ ...t, goalAlarm: v }))} trackColor={{ true: colors.point }} />)}
        {settingRow('기기 연결 해제 알림', '하네스 기기 연결이 끊기면 알려드려요',
          <Switch value={toggles.disconnectAlarm} onValueChange={(v) => setToggles((t) => ({ ...t, disconnectAlarm: v }))} trackColor={{ true: colors.point }} />)}
        {settingRow('배터리 부족 알림', '잔량 20% 이하일 때 알려드려요',
          <Switch value={toggles.lowBattery} onValueChange={(v) => setToggles((t) => ({ ...t, lowBattery: v }))} trackColor={{ true: colors.point }} />)}
      </View>

      <View style={cardStyle}>
        <Text style={styles.cardTitle}>앱</Text>
        {settingRow('위치 권한', 'GPS를 사용하지 않아 위치 권한이 필요 없어요',
          <View style={styles.badge}><Text style={styles.badgeText}>사용 안 함</Text></View>)}
        {settingRow('데이터 관리', '로컬에 저장된 기록을 초기화합니다.',
          <Pressable style={styles.smallBtn} onPress={resetAllData}><Text style={styles.smallBtnText}>초기화</Text></Pressable>)}
        {settingRow('앱 버전', '멍보기 1.0.0', null)}
        {settingRow('고객 지원', 'support@meongbogi.app',
          <Pressable style={styles.smallBtn} onPress={() => showToast('support@meongbogi.app 으로 문의해 주세요')}><Text style={styles.smallBtnText}>문의</Text></Pressable>)}
      </View>
      <View style={styles.note}><Text>📶  </Text><Text style={styles.noteText}>인터넷 없이도 기본 기능을 사용할 수 있습니다. 데이터는 블루투스 연결 시 앱에 동기화됩니다.</Text></View>
    </View>
  );

  const screens = { home: renderHome, activity: renderActivity, stats: renderStats, dogs: renderDogs, settings: renderSettings };
  const navItems = [['home', '⌂', '홈'], ['activity', '◎', '활동 기록'], ['stats', '▥', '통계'], ['dogs', '🐾', '반려견'], ['settings', '⚙', '설정']];

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <View style={styles.logoRow}>
          <View style={styles.logoMark}><Text style={{ fontSize: 18 }}>🐾</Text></View>
          <View>
            <Text style={styles.logo}>멍보기</Text>
            <Text style={styles.logoSub}>BLUETOOTH PET PEDOMETER</Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => showToast(toggles.goalAlarm ? '새 알림이 없어요' : '목표 달성 알림이 꺼져 있어요')} style={{ padding: 6 }}>
            <Text style={{ fontSize: 19 }}>🔔</Text>
          </Pressable>
          <Pressable style={[styles.blePill, !connected && styles.blePillOff]} onPress={toggleConnect}>
            <Text style={[styles.blePillText, !connected && { color: colors.sub }]}>{connected ? '● BLE 연결됨' : '● 연결 끊김'}</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.main} showsVerticalScrollIndicator={false}>
        {screens[tab]()}
      </ScrollView>

      <View style={[styles.bottomNav, { paddingBottom: 8 + insets.bottom }]}>
        {navItems.map(([key, icon, label]) => (
          <Pressable key={key} onPress={() => setTab(key)} style={styles.navBtn}>
            <View style={[styles.navIco, tab === key && styles.navIcoOn]}>
              <Text style={[styles.navIconText, tab === key && { color: colors.pointDark }]}>{icon}</Text>
            </View>
            <Text style={[styles.navLabel, tab === key && styles.navLabelOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {toastMsg ? (
        <View style={[styles.toast, { bottom: 96 + insets.bottom }]}><Text style={styles.toastText}>{toastMsg}</Text></View>
      ) : null}

      <Modal visible={addVisible} transparent animationType="fade" onRequestClose={() => setAddVisible(false)}>
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>{editingId ? '프로필 수정' : '반려견 추가'}</Text>
            <Text style={styles.desc}>이름과 기본 정보를 입력하세요. 전용 기기는 반려견별로 연결됩니다.</Text>
            <Text style={styles.fieldLabel}>이름</Text>
            <TextInput style={styles.input} value={newName} onChangeText={setNewName} placeholder="예: 초코" />
            <Text style={styles.fieldLabel}>견종</Text>
            <TextInput style={styles.input} value={newBreed} onChangeText={setNewBreed} placeholder="예: 포메라니안" />
            <Text style={styles.fieldLabel}>체중</Text>
            <TextInput style={styles.input} value={newWeight} onChangeText={setNewWeight} placeholder="예: 2.8kg" />
            <Text style={styles.fieldLabel}>생년월일</Text>
            <TextInput style={styles.input} value={newBirth} onChangeText={setNewBirth} placeholder="예: 2022-05-01" />
            <Text style={styles.fieldLabel}>성별</Text>
            <View style={[styles.chipRow, { marginTop: 0 }]}>
              {['수컷', '암컷'].map((g) => (
                <Pressable key={g} onPress={() => setNewGender(g)} style={[styles.dogChip, newGender === g && styles.dogChipOn]}>
                  <Text style={[styles.dogChipText, newGender === g && styles.dogChipTextOn]}>{g}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.btnRow}>
              <Pressable style={[styles.btn, styles.btnMint]} onPress={() => setAddVisible(false)}><Text style={[styles.btnText, styles.btnMintText]}>취소</Text></Pressable>
              <Pressable style={styles.btn} onPress={saveDogForm}><Text style={styles.btnText}>{editingId ? '저장하기' : '추가하기'}</Text></Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

export default function AppWrapper() {
  return (
    <SafeAreaProvider>
      <App />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: padding, paddingVertical: 12 },
  logoRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  logoMark: { width: 36, height: 36, borderRadius: 12, backgroundColor: colors.point, alignItems: 'center', justifyContent: 'center' },
  logo: { fontSize: 20, fontWeight: '800', color: colors.text, letterSpacing: -0.5 },
  logoSub: { fontSize: 9, color: colors.sub, fontWeight: '600' },
  blePill: { backgroundColor: colors.mint, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  blePillOff: { backgroundColor: '#F1F1F1' },
  blePillText: { fontSize: 12, fontWeight: '700', color: '#1E7A55' },
  main: { paddingHorizontal: padding, paddingBottom: 120 },
  h1: { fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: -0.5, marginTop: 10, marginBottom: 4 },
  desc: { fontSize: 13, color: colors.sub, lineHeight: 19, marginBottom: 16 },
  card: { backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 18, marginBottom: 12 },
  mintCard: { backgroundColor: colors.mint, borderColor: 'transparent' },
  selectedCard: { borderColor: colors.point, backgroundColor: colors.mint },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowBet: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  avatar: { width: 56, height: 56, borderRadius: 20, backgroundColor: colors.mint, alignItems: 'center', justifyContent: 'center' },
  dogName: { fontSize: 18, fontWeight: '800', color: colors.text },
  subText: { fontSize: 12, color: colors.sub, marginTop: 2 },
  bold: { fontSize: 14, fontWeight: '700', color: colors.text },
  boldLg: { fontSize: 17, fontWeight: '700', color: colors.text },
  dogChip: { borderWidth: 1, borderColor: '#DCEBE2', backgroundColor: '#fff', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 7 },
  dogChipOn: { backgroundColor: colors.text, borderColor: colors.text },
  dogChipText: { fontSize: 12, fontWeight: '700', color: colors.sub },
  dogChipTextOn: { color: '#fff' },
  ring: { width: 120, height: 120, borderRadius: 60, borderWidth: 11, borderColor: colors.point, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  ringNum: { fontSize: 20, fontWeight: '800', color: colors.text },
  goalRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: 'rgba(37,43,41,0.06)' },
  progress: { height: 8, borderRadius: 99, backgroundColor: '#fff', overflow: 'hidden', marginTop: 10 },
  progressBar: { height: '100%', backgroundColor: colors.point, borderRadius: 99 },
  grid2: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 12, gap: 12 },
  statCard: { width: '48%', backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, borderRadius: radius.card, padding: 16 },
  statNum: { fontSize: 20, fontWeight: '800', color: colors.text, marginTop: 8, marginBottom: 4 },
  grid3: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  statCardSm: { flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: colors.line, borderRadius: 18, padding: 13 },
  statNumSm: { fontSize: 16, fontWeight: '800', color: colors.text, marginTop: 8 },
  btnRow: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, backgroundColor: colors.point, borderRadius: radius.button, paddingVertical: 13, alignItems: 'center' },
  btnMint: { backgroundColor: colors.mint },
  btnText: { fontSize: 14, fontWeight: '800', color: '#103B2B' },
  btnMintText: { color: '#1E7A55' },
  smallBtn: { backgroundColor: colors.mint, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10 },
  smallBtnText: { fontSize: 13, fontWeight: '800', color: '#1E7A55' },
  hoursLabel: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 },
  dateChip: { width: 52, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fff', borderRadius: 16, paddingVertical: 9, alignItems: 'center', marginRight: 8 },
  dateChipOn: { backgroundColor: colors.text, borderColor: colors.text },
  dateNum: { fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 4 },
  mintLabel: { fontSize: 12, fontWeight: '700', color: '#5B7A6C' },
  detailNum: { fontSize: 26, fontWeight: '800', color: colors.text, marginVertical: 4 },
  segmented: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 16, padding: 4, marginBottom: 12 },
  segBtn: { flex: 1, borderRadius: 12, paddingVertical: 10, alignItems: 'center' },
  segBtnOn: { backgroundColor: '#fff' },
  segText: { fontSize: 13, fontWeight: '700', color: colors.sub },
  segTextOn: { color: colors.text },
  delta: { fontSize: 12, fontWeight: '700', color: '#1E7A55' },
  note: { flexDirection: 'row', backgroundColor: colors.card, borderRadius: 18, padding: 14, marginBottom: 12 },
  noteText: { flex: 1, fontSize: 12, lineHeight: 18, color: '#68736D' },
  chipRow: { flexDirection: 'row', gap: 8, marginVertical: 12 },
  goalVal: { fontSize: 22, fontWeight: '800', color: colors.text },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  badge: { backgroundColor: colors.mint, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 6 },
  badgeText: { fontSize: 11, fontWeight: '800', color: '#1E7A55' },
  bottomNav: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.97)', borderTopWidth: 1, borderTopColor: colors.line, flexDirection: 'row', paddingVertical: 8, paddingHorizontal: 10 },
  navBtn: { flex: 1, alignItems: 'center', gap: 4 },
  navIco: { width: 38, height: 26, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  navIcoOn: { backgroundColor: colors.mint },
  navIconText: { fontSize: 16, color: colors.sub },
  navLabel: { fontSize: 10, fontWeight: '700', color: colors.sub },
  navLabelOn: { color: '#145C40' },
  toast: { position: 'absolute', left: padding, right: padding, bottom: 96, backgroundColor: colors.text, borderRadius: 16, paddingVertical: 13, paddingHorizontal: 16, alignItems: 'center' },
  toastText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  modalBg: { flex: 1, backgroundColor: 'rgba(37,43,41,0.35)', justifyContent: 'center', paddingHorizontal: 20 },
  modalCard: { backgroundColor: '#fff', borderRadius: 24, padding: 22 },
  modalTitle: { fontSize: 19, fontWeight: '800', color: colors.text, marginBottom: 6 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: colors.sub, marginBottom: 7 },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, marginBottom: 12, fontSize: 14 },
});
