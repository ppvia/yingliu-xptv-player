// Single-file Worker: Cheerio and CryptoJS are bundled in.
import * as cheerio from 'cheerio/slim';
import CryptoJS from 'crypto-js';
import {start} from './core.js';
start({cheerio:()=>cheerio,crypto:()=>CryptoJS});
