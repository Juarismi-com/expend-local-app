import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { IonicModule } from '@ionic/angular';

import { KeyboardPageRoutingModule } from './keyboard-routing.module';

import { KeyboardPage } from './keyboard.page';
import { FacturaModalComponent } from 'src/app/components/factura-modal/factura-modal.component';
import { ReclamoQrModalComponent } from 'src/app/components/reclamo-qr-modal/reclamo-qr-modal.component';

@NgModule({
  imports: [
    CommonModule,
    FormsModule,
    IonicModule,
    KeyboardPageRoutingModule
  ],
  declarations: [KeyboardPage, FacturaModalComponent, ReclamoQrModalComponent]
})
export class KeyboardPageModule {}
