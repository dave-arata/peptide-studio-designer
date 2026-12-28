import {compareContacts} from './patient-contacts-model.js'

self.onmessage=e=>{
  try{self.postMessage(compareContacts(e.data.rows,e.data.cutoff))}
  catch(error){self.postMessage({error:error.message})}
}
