import {createClient} from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.95.0/+esm';
import {mount} from './app.mjs';
import {url,key} from './config.mjs';
const db=createClient(url,key);
mount(db);
