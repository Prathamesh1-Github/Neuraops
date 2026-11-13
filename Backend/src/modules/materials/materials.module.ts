import { Module } from '@nestjs/common';
import { ProductsModule } from '../products/products.module';
import { PackagingMaterialsController, RawMaterialsController } from './materials.controllers';
import { PackagingMaterialsService } from './packaging-materials.service';
import { RawMaterialsService } from './raw-materials.service';

@Module({
  imports: [ProductsModule],
  controllers: [RawMaterialsController, PackagingMaterialsController],
  providers: [RawMaterialsService, PackagingMaterialsService],
})
export class MaterialsModule {}
