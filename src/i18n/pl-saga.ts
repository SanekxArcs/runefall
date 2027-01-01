import { ukSaga } from './uk-saga';

export const plSaga: Record<keyof typeof ukSaga, string> = ukSaga;
