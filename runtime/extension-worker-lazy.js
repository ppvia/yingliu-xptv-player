// Cloudflare build: CryptoJS is bundled, Cheerio (two thirds of the Worker's
// weight) is fetched with importScripts the first time a script calls
// createCheerio(). importScripts is synchronous in a classic Worker, so the
// XPTV contract is unchanged; sources that never parse HTML never download it.
import CryptoJS from 'crypto-js';
import {start} from './core.js';
let cheerio=null;
start({
  cheerio:()=>{if(!cheerio){importScripts(__CHEERIO_URL__);cheerio=self.__xptvCheerio;}return cheerio;},
  crypto:()=>CryptoJS,
});
