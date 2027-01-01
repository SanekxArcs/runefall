import { ukSaga } from './uk-saga';

export const enSaga: Record<keyof typeof ukSaga, string> = ukSaga;
